-- LOCAL SCRATCH CLUSTER ONLY. Loaded by run-staff-provisioning-local.mjs.
-- Exercises the actual RPC extracted from draft 018, not a JS simulation.
-- No connection string or live environment is accepted by the runner.

DO $$
DECLARE
  r TEXT;
  t TEXT;
  a TEXT;
  op UUID := '33333333-3333-4333-8333-333333333333';
  admin_id UUID := '11111111-1111-4111-8111-111111111111';
  staff_id UUID := '22222222-2222-4222-8222-222222222222';
  lease UUID := '44444444-4444-4444-8444-444444444444';
  supplied UUID;
  rejected BOOLEAN;
  result JSONB;
  old_audits BIGINT;
BEGIN
  IF session_user <> 'pinjam_local'
     OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_018' THEN
    RAISE EXCEPTION 'Refusing SQL regression outside its private local runner';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.staff_provisioning_operations'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Provisioning RLS must be enabled';
  END IF;
  FOR r IN SELECT unnest(ARRAY['anon','authenticated']) LOOP
    FOREACH t IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege(r,'public.staff_provisioning_operations',t) THEN RAISE EXCEPTION 'Unexpected client table privilege: % %',r,t; END IF;
    END LOOP;
    IF has_function_privilege(r,'public.rpc_staff_provisioning(text,uuid,uuid,text,jsonb,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected client RPC privilege'; END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['SELECT','INSERT','UPDATE'] LOOP
    IF NOT has_table_privilege('service_role','public.staff_provisioning_operations',t) THEN RAISE EXCEPTION 'Missing service privilege: %',t; END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
    IF has_table_privilege('service_role','public.staff_provisioning_operations',t) THEN RAISE EXCEPTION 'Excess service privilege: %',t; END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role','public.rpc_staff_provisioning(text,uuid,uuid,text,jsonb,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Missing service RPC privilege'; END IF;

  FOREACH a IN ARRAY ARRAY['auth_ready','invited','failed','complete','release_complete'] LOOP
    FOREACH t IN ARRAY ARRAY['parameter_null','stored_null','both_null','expiry_null','expired','mismatch','valid'] LOOP
      UPDATE public.users SET account_status='PENDING_VERIFICATION' WHERE id=staff_id;
      UPDATE public.staff_provisioning_operations SET
        status=CASE WHEN a='auth_ready' THEN 'RESERVED' WHEN a IN ('complete','release_complete') THEN 'ACCEPTED' ELSE 'AUTH_READY' END,
        lease_id=CASE WHEN t IN ('stored_null','both_null') THEN NULL ELSE lease END,
        lease_until=CASE WHEN t IN ('expiry_null','both_null') THEN NULL WHEN t='expired' THEN clock_timestamp()-interval '1 second' ELSE clock_timestamp()+interval '1 minute' END,
        grant_hash=repeat('a',64),grant_expires_at=clock_timestamp()+interval '15 minutes',last_error=NULL
        WHERE id=op;
      supplied := CASE WHEN t IN ('parameter_null','both_null') THEN NULL WHEN t='mismatch' THEN '55555555-5555-4555-8555-555555555555'::uuid ELSE lease END;
      SELECT count(*) INTO old_audits FROM public.audit_logs;
      rejected := false;
      BEGIN
        result := public.rpc_staff_provisioning(a,admin_id,op,NULL,
          jsonb_build_object('grant_hash',repeat('a',64),'error','AUTH_UNAVAILABLE'),supplied,'req_local_guard');
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM<>'PINJAM_STAFF:IN_PROGRESS' THEN RAISE; END IF;
        rejected := true;
      END;
      IF rejected IS DISTINCT FROM (t<>'valid') THEN RAISE EXCEPTION 'Lease regression failed: action=% case=% rejected=%',a,t,rejected; END IF;
      IF rejected AND ((SELECT account_status FROM public.users WHERE id=staff_id)<>'PENDING_VERIFICATION'
          OR (SELECT count(*) FROM public.audit_logs)<>old_audits) THEN RAISE EXCEPTION 'Rejected transition changed profile/audit'; END IF;
      IF a='complete' AND t='valid' AND ((SELECT account_status FROM public.users WHERE id=staff_id)<>'ACTIVE'
          OR (SELECT count(*) FROM public.audit_logs)<>old_audits+1) THEN RAISE EXCEPTION 'Valid completion did not activate+audit'; END IF;
    END LOOP;
  END LOOP;

  -- A direct COMPLETE replay cannot silently bypass its guard with NULL lease.
  UPDATE public.staff_provisioning_operations SET status='ACTIVE',lease_id=NULL,lease_until=NULL WHERE id=op;
  UPDATE public.users SET account_status='ACTIVE' WHERE id=staff_id;
  rejected := false;
  BEGIN
    PERFORM public.rpc_staff_provisioning('complete',NULL,op,NULL,jsonb_build_object('grant_hash',repeat('a',64)),NULL,'req_local_active');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'PINJAM_STAFF:IN_PROGRESS' THEN RAISE; END IF;
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'ACTIVE direct COMPLETE bypassed NULL guard'; END IF;
END;
$$;
