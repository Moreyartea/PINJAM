-- DRAFT: requires explicit approval before application to PINJAM_TESTING.
-- No existing users are migrated or promoted. No email is sent by this migration.
BEGIN;
CREATE TABLE public.staff_provisioning_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_hash TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
  full_name TEXT NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 120),
  user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
  auth_user_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status TEXT NOT NULL DEFAULT 'RESERVED' CHECK (status IN ('RESERVED','AUTH_READY','INVITED','ACCEPTED','ACTIVE')),
  last_error TEXT CHECK (last_error IN ('AUTH_UNAVAILABLE','EMAIL_ALREADY_EXISTS','DATABASE_UNAVAILABLE')),
  lease_id UUID,
  lease_until TIMESTAMPTZ,
  grant_hash TEXT UNIQUE,
  grant_expires_at TIMESTAMPTZ,
  invited_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (actor_user_id,idempotency_key)
);
ALTER TABLE public.staff_provisioning_operations ENABLE ROW LEVEL SECURITY;
-- Reset inherited/default ACLs (including migration 011's service_role ALL).
-- This changes only this new table, never global default privileges.
REVOKE ALL ON public.staff_provisioning_operations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.staff_provisioning_operations TO service_role;
CREATE INDEX staff_provisioning_created ON public.staff_provisioning_operations(created_at DESC,id);
CREATE TRIGGER staff_provisioning_updated BEFORE UPDATE ON public.staff_provisioning_operations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- One service-role-only dispatcher makes each state transition and its audit atomic.
-- External Auth calls happen BETWEEN these transactions; a fenced lease prevents
-- concurrent workers from recording stale results. Retries retain the same Auth UUID.
CREATE FUNCTION public.rpc_staff_provisioning(
  p_action TEXT, p_actor UUID DEFAULT NULL, p_operation UUID DEFAULT NULL,
  p_key TEXT DEFAULT NULL, p_data JSONB DEFAULT '{}', p_lease UUID DEFAULT NULL,
  p_request_id TEXT DEFAULT 'req_internal'
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v public.staff_provisioning_operations%ROWTYPE;
  v_user UUID;
  v_event TEXT;
  v_before TEXT;
  v_actor UUID;
  v_role TEXT;
  v_now TIMESTAMPTZ;
BEGIN
  IF p_action IN ('reserve','claim','auth_ready','invited','failed') THEN
    PERFORM 1 FROM public.users WHERE id=p_actor AND role='ADMIN' AND account_status='ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_STAFF:FORBIDDEN'; END IF;
  END IF;
  IF p_action='reserve' THEN
    IF p_key IS NULL OR length(p_key) NOT BETWEEN 8 AND 128
       OR coalesce(length(btrim(p_data->>'full_name')),0) NOT BETWEEN 2 AND 120
       OR coalesce(p_data->>'email','')='' OR coalesce(p_data->>'request_hash','')='' THEN
      RAISE EXCEPTION 'PINJAM_STAFF:INVALID_REQUEST';
    END IF;
    -- Serializes same-key and same-email reservations, even before any row exists.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text || ':' || p_key, 18));
    SELECT * INTO v FROM public.staff_provisioning_operations WHERE actor_user_id=p_actor AND idempotency_key=p_key;
    IF FOUND THEN
      IF v.request_hash<>p_data->>'request_hash' THEN RAISE EXCEPTION 'PINJAM_STAFF:IDEMPOTENCY_KEY_REUSED'; END IF;
      RETURN to_jsonb(v);
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(lower(btrim(p_data->>'email')), 18));
    IF EXISTS(SELECT 1 FROM public.users WHERE lower(btrim(email))=lower(btrim(p_data->>'email')))
       OR EXISTS(SELECT 1 FROM public.staff_provisioning_operations WHERE email=lower(btrim(p_data->>'email'))) THEN
      RAISE EXCEPTION 'PINJAM_STAFF:EMAIL_ALREADY_EXISTS';
    END IF;
    INSERT INTO public.users(email,full_name,role,account_status)
      VALUES(lower(btrim(p_data->>'email')),btrim(p_data->>'full_name'),'STAFF','PENDING_VERIFICATION') RETURNING id INTO v_user;
    INSERT INTO public.staff_provisioning_operations(actor_user_id,idempotency_key,request_hash,email,full_name,user_id)
      VALUES(p_actor,p_key,p_data->>'request_hash',lower(btrim(p_data->>'email')),btrim(p_data->>'full_name'),v_user) RETURNING * INTO v;
    v_event := 'STAFF_PROVISIONING_STARTED';
  ELSE
    SELECT * INTO v FROM public.staff_provisioning_operations WHERE id=p_operation FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_STAFF:NOT_FOUND'; END IF;
    v_before := v.status;
    -- Never mutate an ADMIN/KOMTING or a changed/relinked profile.
    PERFORM 1 FROM public.users WHERE id=v.user_id AND role='STAFF'
      AND email=v.email AND (auth_provider_user_id IS NULL OR auth_provider_user_id=v.auth_user_id::text)
      AND account_status=CASE WHEN v.status='ACTIVE' THEN 'ACTIVE' ELSE 'PENDING_VERIFICATION' END FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_STAFF:PROFILE_CONFLICT'; END IF;
    -- Both operation and profile row locks are held now. Never reuse a
    -- timestamp captured before waiting for either lock.
    v_now := clock_timestamp();
    IF p_action='claim' THEN
      IF p_lease IS NULL THEN RAISE EXCEPTION 'PINJAM_STAFF:INVALID_REQUEST'; END IF;
      IF v.status='ACTIVE' THEN RETURN to_jsonb(v); END IF;
      IF v.lease_until>clock_timestamp() THEN RAISE EXCEPTION 'PINJAM_STAFF:IN_PROGRESS'; END IF;
      UPDATE public.staff_provisioning_operations SET lease_id=p_lease,lease_until=clock_timestamp()+interval '3 minutes',last_error=NULL,
        grant_hash=CASE WHEN p_data->>'resend'='true' THEN NULL ELSE grant_hash END,
        grant_expires_at=CASE WHEN p_data->>'resend'='true' THEN NULL ELSE grant_expires_at END WHERE id=v.id RETURNING * INTO v;
      v_event := 'STAFF_PROVISIONING_RETRIED';
    ELSIF p_action='accept' THEN
      IF (p_data->>'auth_user_id') IS DISTINCT FROM v.auth_user_id::text OR v.status NOT IN ('AUTH_READY','INVITED','ACCEPTED')
         OR coalesce(p_data->>'grant_hash','') !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'PINJAM_STAFF:INVITATION_INVALID'; END IF;
      IF v.lease_until>clock_timestamp() AND v.status='ACCEPTED' THEN RAISE EXCEPTION 'PINJAM_STAFF:IN_PROGRESS'; END IF;
      UPDATE public.users SET auth_provider_user_id=v.auth_user_id::text WHERE id=v.user_id;
      UPDATE public.staff_provisioning_operations SET status='ACCEPTED',accepted_at=v_now,
        grant_hash=p_data->>'grant_hash',grant_expires_at=clock_timestamp()+interval '15 minutes',lease_id=NULL,lease_until=NULL,last_error=NULL
        WHERE id=v.id RETURNING * INTO v;
      v_event := 'STAFF_INVITATION_ACCEPTED';
    ELSIF p_action IN ('claim_complete','complete','release_complete') THEN
      IF v.grant_hash IS DISTINCT FROM p_data->>'grant_hash' OR coalesce(v.grant_expires_at,clock_timestamp())<=clock_timestamp() OR v.status NOT IN ('ACCEPTED','ACTIVE') THEN
        RAISE EXCEPTION 'PINJAM_STAFF:INVITATION_INVALID'; END IF;
      IF p_action='claim_complete' THEN
        IF p_lease IS NULL THEN RAISE EXCEPTION 'PINJAM_STAFF:INVALID_REQUEST'; END IF;
        -- Completed requests may read the final result here. COMPLETE itself
        -- must always pass the non-NULL ownership/expiry guard below.
        IF v.status='ACTIVE' THEN RETURN to_jsonb(v); END IF;
        IF v.lease_until>clock_timestamp() THEN RAISE EXCEPTION 'PINJAM_STAFF:IN_PROGRESS'; END IF;
        UPDATE public.staff_provisioning_operations SET lease_id=p_lease,lease_until=clock_timestamp()+interval '3 minutes' WHERE id=v.id RETURNING * INTO v;
        RETURN to_jsonb(v);
      END IF;
      IF p_lease IS NULL
         OR v.lease_id IS NULL
         OR v.lease_until IS NULL
         OR v.lease_id IS DISTINCT FROM p_lease
         OR v.lease_until <= clock_timestamp() THEN
        RAISE EXCEPTION 'PINJAM_STAFF:IN_PROGRESS';
      END IF;
      IF p_action='release_complete' THEN
        UPDATE public.staff_provisioning_operations SET lease_id=NULL,lease_until=NULL,last_error='AUTH_UNAVAILABLE' WHERE id=v.id RETURNING * INTO v;
        v_event := 'STAFF_ONBOARDING_FAILED';
      ELSE
        UPDATE public.users SET account_status='ACTIVE',auth_provider_user_id=v.auth_user_id::text WHERE id=v.user_id;
        UPDATE public.staff_provisioning_operations SET status='ACTIVE',activated_at=v_now,last_error=NULL,lease_id=NULL,lease_until=NULL WHERE id=v.id RETURNING * INTO v;
        v_event := 'STAFF_ACTIVATED';
      END IF;
    ELSIF p_action IN ('auth_ready','invited','failed') THEN
      IF p_lease IS NULL
         OR v.lease_id IS NULL
         OR v.lease_until IS NULL
         OR v.lease_id IS DISTINCT FROM p_lease
         OR v.lease_until <= clock_timestamp() THEN
        RAISE EXCEPTION 'PINJAM_STAFF:IN_PROGRESS';
      END IF;
      IF p_action='auth_ready' THEN
        IF v.status<>'RESERVED' THEN RAISE EXCEPTION 'PINJAM_STAFF:PROFILE_CONFLICT'; END IF;
        UPDATE public.users SET auth_provider_user_id=v.auth_user_id::text WHERE id=v.user_id;
        UPDATE public.staff_provisioning_operations SET status='AUTH_READY' WHERE id=v.id RETURNING * INTO v;
        v_event := 'STAFF_AUTH_LINKED';
      ELSIF p_action='invited' THEN
        UPDATE public.staff_provisioning_operations SET status=CASE WHEN status='ACCEPTED' THEN 'ACCEPTED' ELSE 'INVITED' END,
          invited_at=v_now,lease_id=NULL,lease_until=NULL,last_error=NULL WHERE id=v.id RETURNING * INTO v;
        v_event := 'STAFF_INVITATION_SENT';
      ELSE
        UPDATE public.staff_provisioning_operations SET last_error=p_data->>'error',lease_id=NULL,lease_until=NULL WHERE id=v.id RETURNING * INTO v;
        v_event := 'STAFF_PROVISIONING_FAILED';
      END IF;
    ELSE RAISE EXCEPTION 'PINJAM_STAFF:INVALID_REQUEST'; END IF;
  END IF;
  v_actor := CASE WHEN p_action IN ('accept','complete','release_complete') THEN v.user_id ELSE p_actor END;
  v_role := CASE WHEN p_action IN ('accept','complete','release_complete') THEN 'STAFF' ELSE 'ADMIN' END;
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,request_id)
    VALUES(v_actor,v_role,'API',v_event,'USER',v.user_id::text,
      jsonb_build_object('provisioning_status',v_before),
      jsonb_build_object('operation_id',v.id,'provisioning_status',v.status,'account_status',CASE WHEN v.status='ACTIVE' THEN 'ACTIVE' ELSE 'PENDING_VERIFICATION' END,'error_code',v.last_error),p_request_id);
  RETURN to_jsonb(v);
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_staff_provisioning(TEXT,UUID,UUID,TEXT,JSONB,UUID,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_staff_provisioning(TEXT,UUID,UUID,TEXT,JSONB,UUID,TEXT) TO service_role;
COMMIT;
