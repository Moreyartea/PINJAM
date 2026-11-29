-- Only run through run-admin-corrections-local.mjs in a fresh private cluster.
DO $$ BEGIN
 IF session_user <> 'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_019' THEN
   RAISE EXCEPTION 'Refusing nonlocal correction regression';
 END IF;
END $$;
BEGIN;
INSERT INTO public.users(id,email,full_name,role,account_status) VALUES
 ('11111111-1111-4111-8111-111111111111','admin@local.invalid','Admin','ADMIN','ACTIVE'),
 ('11111111-1111-4111-8111-111111111112','staff@local.invalid','Staff','STAFF','ACTIVE'),
 ('11111111-1111-4111-8111-111111111113','k1@local.invalid','K1','KOMTING','ACTIVE'),
 ('11111111-1111-4111-8111-111111111114','k2@local.invalid','K2','KOMTING','ACTIVE');
INSERT INTO public.projectors(id,asset_code,name,physical_status) VALUES
 ('22222222-2222-4222-8222-222222222221','LOCAL-A','A','BORROWED'),
 ('22222222-2222-4222-8222-222222222222','LOCAL-B','B','AVAILABLE');
INSERT INTO public.bookings(id,booking_code,komting_id,projector_id,booking_date,start_time,start_at,estimated_return_at,status,operating_hours_snapshot,pickup_window_start_at,pickup_window_end_at)
SELECT id,code,k,p,'2026-11-28','09:00','2026-11-28T02:00Z','2026-11-28T05:00Z','FULFILLED','{}','2026-11-28T01:30Z','2026-11-28T02:15Z' FROM (VALUES
 ('33333333-3333-4333-8333-333333333331'::uuid,'LOCAL-BKG-A','11111111-1111-4111-8111-111111111113'::uuid,'22222222-2222-4222-8222-222222222221'::uuid),
 ('33333333-3333-4333-8333-333333333332'::uuid,'LOCAL-BKG-B','11111111-1111-4111-8111-111111111114'::uuid,'22222222-2222-4222-8222-222222222222'::uuid)) t(id,code,k,p);
INSERT INTO public.loans(id,booking_id,projector_id,komting_id,status,picked_up_at,pickup_processed_by,pickup_received_by,representative_name,returned_at,return_processed_by,return_received_by,return_representative_name)
VALUES
 ('44444444-4444-4444-8444-444444444441','33333333-3333-4333-8333-333333333331','22222222-2222-4222-8222-222222222221','11111111-1111-4111-8111-111111111113','ACTIVE','2026-11-28T02:00Z','11111111-1111-4111-8111-111111111112','REPRESENTATIVE','Old',NULL,NULL,NULL,NULL),
 ('44444444-4444-4444-8444-444444444442','33333333-3333-4333-8333-333333333332','22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111114','RETURNED','2026-11-28T02:00Z','11111111-1111-4111-8111-111111111112','KOMTING',NULL,'2026-11-28T03:00Z','11111111-1111-4111-8111-111111111112','REPRESENTATIVE','Return Old');
-- Same timestamp inspection/maintenance exercises lifecycle_seq's causal tie-break.
INSERT INTO public.return_inspections(id,loan_id,projector_condition,accessories_condition,note,unit_disposition,inspected_by,inspected_at)
VALUES('55555555-5555-4555-8555-555555555555','44444444-4444-4444-8444-444444444442','NORMAL','COMPLETE','Old note','MAINTENANCE','11111111-1111-4111-8111-111111111112','2026-11-28T03:00Z');
INSERT INTO public.maintenance_records(projector_id,reason,status,created_by,started_at,completed_by,completed_at)
VALUES('22222222-2222-4222-8222-222222222222','Local repair','COMPLETED','11111111-1111-4111-8111-111111111112','2026-11-28T03:00Z','11111111-1111-4111-8111-111111111112','2026-11-28T04:00Z');
COMMIT;

CREATE FUNCTION pg_temp.assert_true(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',label; END IF; END; $$;
CREATE FUNCTION pg_temp.correct(field text, old_value text, new_value text, key text, actor uuid DEFAULT '11111111-1111-4111-8111-111111111111', loan uuid DEFAULT '44444444-4444-4444-8444-444444444441') RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.rpc_admin_correct_transaction(loan,actor,jsonb_build_object('reason','Local correction test reason.','correction',jsonb_build_object('field',field,'expected_value',old_value,'new_value',new_value)),key,'req_local'); $$;
CREATE FUNCTION pg_temp.expect_error(field text, old_value text, new_value text, key text, expected text, actor uuid DEFAULT '11111111-1111-4111-8111-111111111111', loan uuid DEFAULT '44444444-4444-4444-8444-444444444441') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN PERFORM pg_temp.correct(field,old_value,new_value,key,actor,loan);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='PINJAM_CORRECTION:'||expected THEN RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'Expected error: %',expected;
END; $$;
DO $$
DECLARE a uuid:='11111111-1111-4111-8111-111111111111'; l uuid:='44444444-4444-4444-8444-444444444441';
 r jsonb; replay jsonb; seq bigint; n bigint; role_name text; f text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  FOREACH f IN ARRAY ARRAY['public.rpc_admin_correct_transaction(uuid,uuid,jsonb,text,text)','public.rpc_admin_transaction_correction_context(uuid,uuid)'] LOOP
   PERFORM pg_temp.assert_true(NOT has_function_privilege(role_name,f,'EXECUTE'),'client RPC denied');
  END LOOP;
 END LOOP;
 PERFORM pg_temp.assert_true(has_function_privilege('service_role','public.rpc_admin_correct_transaction(uuid,uuid,jsonb,text,text)','EXECUTE'),'service RPC allowed');
 PERFORM pg_temp.assert_true((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.rpc_admin_correct_transaction(uuid,uuid,jsonb,text,text)'::regprocedure),'secure definer search path');
 -- Direct RPC callers cannot omit values or bypass HTTP validation.
 FOREACH f IN ARRAY ARRAY['null','[]','{}','{"reason":"short","correction":{}}',
   '{"reason":"Valid correction reason","correction":{"field":"representative_name","new_value":"New"}}',
   '{"reason":"Valid correction reason","correction":{"field":"representative_name","expected_value":{},"new_value":"New"}}'] LOOP
  BEGIN
   PERFORM public.rpc_admin_correct_transaction(l,a,f::jsonb,'invalid_json_01','req_local');
   RAISE EXCEPTION 'Invalid payload was accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_CORRECTION:INVALID_REQUEST' THEN RAISE; END IF; END;
 END LOOP;
 r:=public.rpc_admin_transaction_correction_context(l,a);
 PERFORM pg_temp.assert_true(r->'fields'->0->>'eligible'='true' AND r->'fields'->2->>'eligible'='false','context status matrix');
 PERFORM pg_temp.expect_error('status','ACTIVE','RETURNED','test_bad_field','CORRECTION_FIELD_NOT_ALLOWED');
 PERFORM pg_temp.expect_error('representative_name','Old','New','test_staff_denied','FORBIDDEN','11111111-1111-4111-8111-111111111112');
 PERFORM pg_temp.expect_error('return_representative_name',NULL,'New','test_active_return','CORRECTION_NOT_ALLOWED');
 PERFORM pg_temp.expect_error('return_inspections.note',NULL,'New','test_active_note','CORRECTION_NOT_ALLOWED');
 PERFORM pg_temp.expect_error('representative_name',NULL,'New','test_pickup_komting','CORRECTION_NOT_ALLOWED',a,'44444444-4444-4444-8444-444444444442');
 PERFORM pg_temp.expect_error('representative_name','wrong','New','test_stale','CORRECTION_CONFLICT');
 PERFORM pg_temp.expect_error('representative_name','Old','Old','test_nochange','CORRECTION_NO_CHANGE');
 SELECT lifecycle_seq INTO seq FROM public.loans WHERE id=l;
 r:=pg_temp.correct('representative_name','Old','New','test_success_01');
 replay:=pg_temp.correct('representative_name','Old',' New ','test_success_01');
 PERFORM pg_temp.assert_true(r=replay,'normalized replay same result after CAS changed');
 PERFORM pg_temp.assert_true((SELECT count(*)=1 FROM public.audit_logs WHERE entity_id=l::text),'one audit on replay');
 PERFORM pg_temp.assert_true((SELECT lifecycle_seq=seq AND status='ACTIVE' FROM public.loans WHERE id=l),'metadata preserves sequence/status');
 PERFORM pg_temp.assert_true((SELECT before_data->>'value'='Old' AND after_data->>'value'='New' AND reason='Local correction test reason.' AND actor_role='ADMIN' FROM public.audit_logs WHERE id=(r->>'audit_log_id')::uuid),'audit before after reason actor');
 PERFORM pg_temp.expect_error('representative_name','Old','Other','test_success_01','IDEMPOTENCY_KEY_REUSED');
 UPDATE public.idempotency_records SET expires_at=clock_timestamp()-interval '1 second',created_at=clock_timestamp()-interval '2 days' WHERE idempotency_key='test_success_01';
 PERFORM pg_temp.expect_error('representative_name','Old','New','test_success_01','IDEMPOTENCY_KEY_EXPIRED');
 SELECT lifecycle_seq INTO seq FROM public.return_inspections WHERE loan_id='44444444-4444-4444-8444-444444444442';
 PERFORM pg_temp.correct('return_inspections.note','Old note',NULL,'test_note_null',a,'44444444-4444-4444-8444-444444444442');
 PERFORM pg_temp.assert_true((SELECT lifecycle_seq=seq AND note IS NULL FROM public.return_inspections WHERE loan_id='44444444-4444-4444-8444-444444444442'),'old inspection metadata preserves causal order');
 PERFORM pg_temp.correct('return_representative_name','Return Old','Return New','test_return_name',a,'44444444-4444-4444-8444-444444444442');
 PERFORM pg_temp.assert_true((SELECT physical_status='AVAILABLE' FROM public.projectors WHERE asset_code='LOCAL-B'),'maintenance resolution not reversed');
 UPDATE public.users SET account_status='INACTIVE' WHERE id=a;
 PERFORM pg_temp.expect_error('representative_name','New','Again','test_admin_inactive','ACCOUNT_NOT_ACTIVE');
 UPDATE public.users SET account_status='ACTIVE' WHERE id=a;
 SELECT count(*) INTO n FROM public.audit_logs;
 BEGIN UPDATE public.audit_logs SET reason='overwrite'; RAISE EXCEPTION 'append-only missing'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM pg_temp.assert_true((SELECT count(*)=n FROM public.audit_logs),'old audit retained');
END $$;
-- Inject actual SQL failures at audit and idempotency insert boundaries, not JS mocks.
CREATE FUNCTION pg_temp.reject_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'INJECTED_ROLLBACK'; END; $$;
CREATE TRIGGER local_reject_audit BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_insert();
DO $$ BEGIN
 BEGIN PERFORM pg_temp.correct('representative_name','New','Must rollback','test_rollback_audit');
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_ROLLBACK' THEN RAISE; END IF; END;
 PERFORM pg_temp.assert_true((SELECT representative_name='New' FROM public.loans WHERE id='44444444-4444-4444-8444-444444444441'),'audit failure rolled back update');
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM public.idempotency_records WHERE idempotency_key='test_rollback_audit'),'audit failure no cache');
END $$;
DROP TRIGGER local_reject_audit ON public.audit_logs;
CREATE TRIGGER local_reject_cache BEFORE INSERT ON public.idempotency_records FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_insert();
DO $$ DECLARE n bigint; BEGIN
 SELECT count(*) INTO n FROM public.audit_logs;
 BEGIN PERFORM pg_temp.correct('representative_name','New','Must rollback','test_rollback_cache');
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_ROLLBACK' THEN RAISE; END IF; END;
 PERFORM pg_temp.assert_true((SELECT representative_name='New' FROM public.loans WHERE id='44444444-4444-4444-8444-444444444441'),'cache failure rolled back update');
 PERFORM pg_temp.assert_true((SELECT count(*)=n FROM public.audit_logs),'cache failure rolled back audit');
END $$;
DROP TRIGGER local_reject_cache ON public.idempotency_records;
SELECT 'PASS_SQL_CORE';
