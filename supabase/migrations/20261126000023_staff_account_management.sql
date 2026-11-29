-- DRAFT023. Local only. ADMIN name edit and ACTIVE<->INACTIVE management.
-- Auth provider is not mutated. PINJAM API and RLS require a new official password login after reactivation.
BEGIN;
-- Bound deployment waits; an error must abort this transaction, never retry automatically.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE public.users ADD COLUMN staff_access_generation INTEGER NOT NULL DEFAULT 0 CHECK(staff_access_generation>=0);
ALTER TABLE public.users ADD COLUMN staff_relogin_after TIMESTAMPTZ;

CREATE FUNCTION public.management_begin(p_actor UUID,p_key TEXT,p_scope TEXT,p_payload JSONB,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE; r public.idempotency_records%ROWTYPE; h TEXT; BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:TRANSACTION_CONFLICT';END IF;
 SELECT * INTO u FROM public.users WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR u.role<>'ADMIN' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:FORBIDDEN';END IF;
 IF u.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:ACCOUNT_NOT_ACTIVE';END IF;
 IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{8,128}$' OR p_request IS NULL OR length(p_request) NOT BETWEEN 1 AND 200 OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 h:=encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_scope||':'||p_key,23));
 SELECT * INTO r FROM public.idempotency_records WHERE actor_user_id=p_actor AND route_or_operation=p_scope AND idempotency_key=p_key FOR UPDATE;
 IF FOUND THEN
  IF r.request_hash IS DISTINCT FROM h THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:IDEMPOTENCY_KEY_REUSED';END IF;
  IF r.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:IDEMPOTENCY_KEY_EXPIRED';END IF;
  IF r.status IS DISTINCT FROM 'COMPLETED' OR r.response_status IS DISTINCT FROM 200 OR jsonb_typeof(r.response_body) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:TRANSACTION_CONFLICT';END IF;
  RETURN r.response_body;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.management_begin(UUID,TEXT,TEXT,JSONB,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.rpc_admin_manage_staff(p_user UUID,p_actor UUID,p_action TEXT,p_data JSONB,p_key TEXT,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE; before_row JSONB; payload JSONB; result JSONB; replay JSONB; scope TEXT;
 name TEXT; reason TEXT; allowed TEXT[]; n TIMESTAMPTZ; audit_id UUID; BEGIN
 IF p_user IS NULL OR p_action IS NULL OR p_action NOT IN ('rename','activate','deactivate') OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 allowed:=CASE WHEN p_action='rename' THEN ARRAY['full_name','expected_value'] ELSE ARRAY['reason','confirmed'] END;
 IF (SELECT count(*) FROM jsonb_object_keys(p_data))<>2 OR NOT(p_data ?& allowed) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) k WHERE NOT(k=ANY(allowed))) THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 IF p_action='rename' THEN
  IF jsonb_typeof(p_data->'full_name') IS DISTINCT FROM 'string' OR jsonb_typeof(p_data->'expected_value') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  name:=public.correction_trim(p_data->>'full_name');
  IF length(name) NOT BETWEEN 2 AND 120 OR (p_data->>'full_name') ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  payload:=jsonb_build_object('full_name',name,'expected_value',p_data->>'expected_value'); reason:='Perubahan nama STAFF oleh ADMIN.';
 ELSE
  IF jsonb_typeof(p_data->'reason') IS DISTINCT FROM 'string' OR p_data->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  reason:=public.correction_trim(p_data->>'reason');IF length(reason) NOT BETWEEN 10 AND 1000 OR (p_data->>'reason') ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  payload:=jsonb_build_object('reason',reason,'confirmed',true);
 END IF;
 scope:='staff:'||p_user::text||':'||p_action;
 replay:=public.management_begin(p_actor,p_key,scope,payload,p_request);IF replay IS NOT NULL THEN RETURN replay;END IF;
 -- Invalid ADMIN/KOMTING targets must not take row locks (actor is already locked FOR SHARE).
 SELECT * INTO u FROM public.users WHERE id=p_user AND role='STAFF' FOR UPDATE;
 IF NOT FOUND OR u.role<>'STAFF' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:NOT_FOUND';END IF;
 IF u.account_status NOT IN ('ACTIVE','INACTIVE') THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:STATE_CONFLICT';END IF;
 before_row:=jsonb_build_object('full_name',u.full_name,'account_status',u.account_status);
 IF p_action='rename' THEN
  IF u.full_name IS DISTINCT FROM p_data->>'expected_value' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:STATE_CONFLICT';END IF;
  IF u.full_name IS NOT DISTINCT FROM name THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:NO_CHANGE';END IF;
  UPDATE public.users SET full_name=name WHERE id=u.id RETURNING * INTO u;
 ELSE
  IF u.auth_provider_user_id IS NULL OR u.account_status IS DISTINCT FROM (CASE WHEN p_action='activate' THEN 'INACTIVE' ELSE 'ACTIVE' END) THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:STATE_CONFLICT';END IF;
  UPDATE public.users SET account_status=CASE WHEN p_action='activate' THEN 'ACTIVE' ELSE 'INACTIVE' END,
   staff_access_generation=staff_access_generation+1,
   staff_relogin_after=to_timestamp(floor(extract(epoch FROM clock_timestamp()))+1) WHERE id=u.id RETURNING * INTO u;
 END IF;
 n:=clock_timestamp();
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,reason,request_id,created_at)
 VALUES(p_actor,'ADMIN','API',CASE p_action WHEN 'rename' THEN 'STAFF_NAME_UPDATED' WHEN 'activate' THEN 'STAFF_REACTIVATED' ELSE 'STAFF_DEACTIVATED' END,'USER',u.id::text,before_row,
  jsonb_build_object('full_name',u.full_name,'account_status',u.account_status,'login_required',p_action='activate'),reason,p_request,n) RETURNING id INTO audit_id;
 result:=jsonb_build_object('staff',jsonb_build_object('id',u.id,'full_name',u.full_name,'email',u.email,'role','STAFF','account_status',u.account_status,'created_at',u.created_at,'updated_at',u.updated_at),'login_required',p_action='activate','audit_log_id',audit_id);
 INSERT INTO public.idempotency_records(idempotency_key,actor_user_id,route_or_operation,request_hash,response_status,response_body,expires_at)
 VALUES(p_key,p_actor,scope,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),200,result,n+interval '24 hours');
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.rpc_admin_manage_staff(UUID,UUID,TEXT,JSONB,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_manage_staff(UUID,UUID,TEXT,JSONB,TEXT,TEXT) TO service_role;

-- Password AMR is an authentication time; refreshed JWT iat does not establish a new password login.
CREATE FUNCTION public.staff_password_time(p_claims JSONB) RETURNS BIGINT
LANGUAGE plpgsql STABLE SET search_path='' AS $$ DECLARE e JSONB; t BIGINT; result BIGINT; BEGIN
 IF jsonb_typeof(p_claims->'amr') IS DISTINCT FROM 'array' THEN RETURN NULL;END IF;
 FOR e IN SELECT * FROM jsonb_array_elements(p_claims->'amr') LOOP
  IF e->>'method'='password' AND jsonb_typeof(e->'timestamp')='number' AND (e->>'timestamp') ~ '^[0-9]{1,12}$' THEN
   t:=(e->>'timestamp')::bigint;result:=GREATEST(result,t);
  END IF;
 END LOOP;RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.staff_password_time(JSONB) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.rpc_staff_session(p_user UUID,p_auth UUID,p_generation INTEGER,p_password_at BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE; BEGIN
 IF p_user IS NULL OR p_auth IS NULL OR p_generation IS NULL OR p_password_at IS NULL THEN RETURN false;END IF;
 SELECT * INTO u FROM public.users WHERE id=p_user FOR SHARE;
 IF NOT FOUND OR u.role<>'STAFF' OR u.account_status<>'ACTIVE' OR u.auth_provider_user_id IS DISTINCT FROM p_auth::text OR u.staff_access_generation IS DISTINCT FROM p_generation THEN RETURN false;END IF;
 IF p_generation=0 THEN RETURN true;END IF;
 RETURN COALESCE(p_password_at>=extract(epoch FROM u.staff_relogin_after) AND p_password_at<=floor(extract(epoch FROM clock_timestamp())),false);
END $$;
REVOKE ALL ON FUNCTION public.rpc_staff_session(UUID,UUID,INTEGER,BIGINT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_staff_session(UUID,UUID,INTEGER,BIGINT) TO service_role;
CREATE FUNCTION public.staff_rls_session_allowed(p_user UUID,p_generation INTEGER) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_user AND u.staff_access_generation=p_generation AND u.account_status='ACTIVE'
  AND (p_generation=0 OR (public.staff_password_time(auth.jwt())>=extract(epoch FROM u.staff_relogin_after)
    AND public.staff_password_time(auth.jwt())<=floor(extract(epoch FROM clock_timestamp())))));
$$;
REVOKE ALL ON FUNCTION public.staff_rls_session_allowed(UUID,INTEGER) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.current_app_user_role() RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN u.role='STAFF' AND (u.account_status<>'ACTIVE' OR NOT public.staff_rls_session_allowed(u.id,u.staff_access_generation)) THEN NULL ELSE u.role END
 FROM public.users u WHERE u.auth_provider_user_id=auth.uid()::text LIMIT 1;
$$;
CREATE OR REPLACE FUNCTION public.current_app_user_is_active() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.users u WHERE u.auth_provider_user_id=auth.uid()::text AND u.account_status='ACTIVE'
  AND (u.role<>'STAFF' OR public.staff_rls_session_allowed(u.id,u.staff_access_generation)));
$$;
COMMIT;
