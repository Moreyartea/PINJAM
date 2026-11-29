-- DRAFT 019: MOD-14 metadata-only corrections. Not applied to Supabase.
-- Dependencies: 001-018. No baseline DML; historical migrations remain unchanged.
BEGIN;

-- Match ECMAScript String.trim exactly; expected_value is intentionally NOT trimmed.
CREATE FUNCTION public.correction_trim(p_text TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$ SELECT pg_catalog.btrim(p_text, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'); $$;
REVOKE ALL ON FUNCTION public.correction_trim(TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- Metadata edits must not reorder historical inspection/maintenance events.
-- All other updates, INSERTs and maintenance events keep the original behavior.
CREATE OR REPLACE FUNCTION public.bump_projector_lifecycle_seq()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'loans'
       AND (pg_catalog.to_jsonb(NEW) - ARRAY['representative_name','return_representative_name','updated_at','lifecycle_seq'])
           IS NOT DISTINCT FROM
           (pg_catalog.to_jsonb(OLD) - ARRAY['representative_name','return_representative_name','updated_at','lifecycle_seq']) THEN
      NEW.lifecycle_seq := OLD.lifecycle_seq;
      RETURN NEW;
    ELSIF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'return_inspections'
       AND (pg_catalog.to_jsonb(NEW) - ARRAY['note','updated_at','lifecycle_seq'])
           IS NOT DISTINCT FROM
           (pg_catalog.to_jsonb(OLD) - ARRAY['note','updated_at','lifecycle_seq']) THEN
      NEW.lifecycle_seq := OLD.lifecycle_seq;
      RETURN NEW;
    END IF;
  END IF;
  NEW.lifecycle_seq := pg_catalog.nextval('public.projector_lifecycle_seq'::pg_catalog.regclass);
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.bump_projector_lifecycle_seq() FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.rpc_admin_transaction_correction_context(p_loan_id UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_inspection public.return_inspections%ROWTYPE;
  v_pickup BOOLEAN;
  v_return BOOLEAN;
  v_note BOOLEAN;
BEGIN
  SELECT * INTO v_actor FROM public.users WHERE id=p_actor;
  IF NOT FOUND OR v_actor.role <> 'ADMIN' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:FORBIDDEN'; END IF;
  IF v_actor.account_status <> 'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:ACCOUNT_NOT_ACTIVE'; END IF;
  IF p_loan_id IS NULL THEN RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST'; END IF;
  SELECT * INTO v_loan FROM public.loans WHERE id=p_loan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_CORRECTION:TRANSACTION_NOT_FOUND'; END IF;
  SELECT * INTO v_inspection FROM public.return_inspections WHERE loan_id=p_loan_id;
  v_pickup := v_loan.status IN ('ACTIVE','RETURNED') AND v_loan.pickup_received_by='REPRESENTATIVE';
  v_return := v_loan.status='RETURNED' AND (v_loan.return_received_by IS NOT DISTINCT FROM 'REPRESENTATIVE');
  v_note := v_loan.status='RETURNED' AND v_inspection.id IS NOT NULL;
  RETURN pg_catalog.jsonb_build_object('transaction_id',v_loan.id,'entity_type','LOAN',
    'booking_id',v_loan.booking_id,'loan_status',v_loan.status,'fields',pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('field','representative_name','value',v_loan.representative_name,
        'eligible',v_pickup,'restriction',CASE WHEN v_pickup THEN NULL ELSE 'PICKUP_REPRESENTATIVE_REQUIRED' END,
        'value_type','string','nullable',false,'max_length',255),
      pg_catalog.jsonb_build_object('field','return_representative_name','value',v_loan.return_representative_name,
        'eligible',v_return,'restriction',CASE WHEN v_return THEN NULL ELSE 'RETURNED_REPRESENTATIVE_REQUIRED' END,
        'value_type','string','nullable',false,'max_length',255),
      pg_catalog.jsonb_build_object('field','return_inspections.note','value',v_inspection.note,
        'eligible',v_note,'restriction',CASE WHEN v_note THEN NULL ELSE 'RETURNED_INSPECTION_REQUIRED' END,
        'value_type','string','nullable',true,'max_length',2000)));
END; $$;

CREATE FUNCTION public.rpc_admin_correct_transaction(
  p_loan_id UUID, p_actor UUID, p_payload JSONB, p_key TEXT, p_request_id TEXT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_inspection public.return_inspections%ROWTYPE;
  v_record public.idempotency_records%ROWTYPE;
  v_c JSONB;
  v_canonical JSONB;
  v_field TEXT;
  v_reason TEXT;
  v_new TEXT;
  v_old TEXT;
  v_expected TEXT;
  v_scope TEXT;
  v_hash TEXT;
  v_now TIMESTAMPTZ;
  v_audit UUID;
  v_result JSONB;
BEGIN
  -- Hold the actor row through commit: deactivation cannot race the mutation.
  SELECT * INTO v_actor FROM public.users WHERE id=p_actor FOR SHARE;
  IF NOT FOUND OR v_actor.role <> 'ADMIN' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:FORBIDDEN'; END IF;
  IF v_actor.account_status <> 'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:ACCOUNT_NOT_ACTIVE'; END IF;
  IF p_loan_id IS NULL OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{8,128}$'
     OR p_request_id IS NULL OR pg_catalog.btrim(p_request_id)='' OR pg_catalog.length(p_request_id)>200 THEN
    RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST';
  END IF;
  IF pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST'; END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_payload))<>2
     OR NOT (p_payload ?& ARRAY['reason','correction'])
     OR pg_catalog.jsonb_typeof(p_payload->'reason') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload->'correction') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST';
  END IF;
  v_reason := public.correction_trim(p_payload->>'reason');
  IF pg_catalog.length(v_reason) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST'; END IF;
  v_c := p_payload->'correction';
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(v_c))<>3
     OR NOT (v_c ?& ARRAY['field','expected_value','new_value']) THEN RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST'; END IF;
  IF pg_catalog.jsonb_typeof(v_c->'field') IS DISTINCT FROM 'string'
     OR (v_c->>'field') NOT IN ('representative_name','return_representative_name','return_inspections.note') THEN
    RAISE EXCEPTION 'PINJAM_CORRECTION:CORRECTION_FIELD_NOT_ALLOWED';
  END IF;
  IF pg_catalog.jsonb_typeof(v_c->'expected_value') NOT IN ('string','null')
     OR pg_catalog.jsonb_typeof(v_c->'new_value') NOT IN ('string','null') THEN RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST'; END IF;
  v_field := v_c->>'field';
  v_expected := v_c->>'expected_value';
  v_new := NULLIF(public.correction_trim(v_c->>'new_value'),'');
  IF (v_field<>'return_inspections.note' AND (v_new IS NULL OR pg_catalog.length(v_new)>255))
     OR (v_field='return_inspections.note' AND pg_catalog.length(v_new)>2000) THEN RAISE EXCEPTION 'PINJAM_CORRECTION:INVALID_REQUEST'; END IF;
  v_canonical := pg_catalog.jsonb_build_object('reason',v_reason,'correction',
    pg_catalog.jsonb_build_object('field',v_field,'expected_value',v_expected,'new_value',v_new));
  v_scope := 'POST /api/v1/admin/transactions/' || p_loan_id::text || '/corrections';
  -- Built-in SHA-256 avoids depending on the installed pgcrypto schema/search_path.
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_canonical::text,'UTF8')),'hex');
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||v_scope||':'||p_key,19));
  SELECT * INTO v_record FROM public.idempotency_records
    WHERE actor_user_id=p_actor AND route_or_operation=v_scope AND idempotency_key=p_key FOR UPDATE;
  IF FOUND THEN
    IF v_record.request_hash IS DISTINCT FROM v_hash THEN RAISE EXCEPTION 'PINJAM_CORRECTION:IDEMPOTENCY_KEY_REUSED'; END IF;
    IF v_record.expires_at<=pg_catalog.clock_timestamp() THEN RAISE EXCEPTION 'PINJAM_CORRECTION:IDEMPOTENCY_KEY_EXPIRED'; END IF;
    IF v_record.status IS DISTINCT FROM 'COMPLETED' OR v_record.response_status IS DISTINCT FROM 200
       OR pg_catalog.jsonb_typeof(v_record.response_body) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'PINJAM_CORRECTION:TRANSACTION_CONFLICT';
    END IF;
    RETURN v_record.response_body;
  END IF;

  -- Follow existing return's loan -> booking -> projector -> inspection order.
  SELECT * INTO v_loan FROM public.loans WHERE id=p_loan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_CORRECTION:TRANSACTION_NOT_FOUND'; END IF;
  PERFORM 1 FROM public.bookings WHERE id=v_loan.booking_id FOR UPDATE;
  PERFORM 1 FROM public.projectors WHERE id=v_loan.projector_id FOR UPDATE;
  IF v_field='return_inspections.note' THEN
    SELECT * INTO v_inspection FROM public.return_inspections WHERE loan_id=p_loan_id FOR UPDATE;
    IF v_loan.status<>'RETURNED' OR NOT FOUND THEN RAISE EXCEPTION 'PINJAM_CORRECTION:CORRECTION_NOT_ALLOWED'; END IF;
    v_old := v_inspection.note;
  ELSIF v_field='representative_name' THEN
    IF v_loan.status NOT IN ('ACTIVE','RETURNED') OR v_loan.pickup_received_by<>'REPRESENTATIVE' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:CORRECTION_NOT_ALLOWED'; END IF;
    v_old := v_loan.representative_name;
  ELSE
    IF v_loan.status<>'RETURNED' OR v_loan.return_received_by IS DISTINCT FROM 'REPRESENTATIVE' THEN RAISE EXCEPTION 'PINJAM_CORRECTION:CORRECTION_NOT_ALLOWED'; END IF;
    v_old := v_loan.return_representative_name;
  END IF;
  IF v_old IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'PINJAM_CORRECTION:CORRECTION_CONFLICT'; END IF;
  IF v_old IS NOT DISTINCT FROM v_new THEN RAISE EXCEPTION 'PINJAM_CORRECTION:CORRECTION_NO_CHANGE'; END IF;
  IF v_field='return_inspections.note' THEN
    UPDATE public.return_inspections SET note=v_new WHERE id=v_inspection.id;
  ELSIF v_field='representative_name' THEN
    UPDATE public.loans SET representative_name=v_new WHERE id=p_loan_id;
  ELSE
    UPDATE public.loans SET return_representative_name=v_new WHERE id=p_loan_id;
  END IF;
  v_now := pg_catalog.clock_timestamp();
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
      before_data,after_data,reason,request_id,created_at)
    VALUES(p_actor,'ADMIN','API','TRANSACTION_CORRECTED','LOAN',p_loan_id::text,
      pg_catalog.jsonb_build_object('field',v_field,'value',v_old,'booking_id',v_loan.booking_id,'inspection_id',v_inspection.id),
      pg_catalog.jsonb_build_object('field',v_field,'value',v_new,'booking_id',v_loan.booking_id,'inspection_id',v_inspection.id),
      v_reason,p_request_id,v_now) RETURNING id INTO v_audit;
  v_result := pg_catalog.jsonb_build_object('transaction_id',p_loan_id,'entity_type','LOAN','field',v_field,
    'before',v_old,'after',v_new,'audit_log_id',v_audit);
  INSERT INTO public.idempotency_records(idempotency_key,actor_user_id,route_or_operation,request_hash,response_status,response_body,expires_at)
    VALUES(p_key,p_actor,v_scope,v_hash,200,v_result,v_now+interval '24 hours');
  RETURN v_result;
END; $$;

REVOKE ALL ON FUNCTION public.rpc_admin_transaction_correction_context(UUID,UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.rpc_admin_correct_transaction(UUID,UUID,JSONB,TEXT,TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_transaction_correction_context(UUID,UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_correct_transaction(UUID,UUID,JSONB,TEXT,TEXT) TO service_role;
COMMIT;
