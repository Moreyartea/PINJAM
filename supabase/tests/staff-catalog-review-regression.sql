-- Local-only final review extension. Never execute against Supabase.
DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_024' THEN RAISE EXCEPTION 'Wrong cluster';END IF;END $$;
DO $$ DECLARE f TEXT;r TEXT;t TEXT; BEGIN
 FOREACH f IN ARRAY ARRAY[
 'public.rpc_admin_manage_staff(uuid,uuid,text,jsonb,text,text)',
 'public.rpc_admin_catalog(text,uuid,uuid,jsonb,text,text)',
 'public.rpc_staff_session(uuid,uuid,integer,bigint)',
 'public.rpc_komting_submit_application(uuid,text,text,text,text)'] LOOP
  PERFORM public.local_gap_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] AND proowner=(SELECT oid FROM pg_roles WHERE rolname=session_user) FROM pg_proc WHERE oid=f::regprocedure),'trusted definer safe path/timeout');
  PERFORM public.local_gap_assert(has_function_privilege('service_role',f,'EXECUTE'),'service RPC allow');
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP PERFORM public.local_gap_assert(NOT has_function_privilege(r,f,'EXECUTE'),'client RPC deny');END LOOP;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['public.management_begin(uuid,text,text,jsonb,text)','public.staff_password_time(jsonb)','public.staff_rls_session_allowed(uuid,integer)','public.guard_active_class_catalog()'] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP PERFORM public.local_gap_assert(NOT has_function_privilege(r,f,'EXECUTE'),'private helper no app execute despite inherited defaults');END LOOP;
  PERFORM public.local_gap_assert((SELECT proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid=f::regprocedure),'private helper safe path');
 END LOOP;
 FOREACH f IN ARRAY ARRAY['public.current_app_user_role()','public.current_app_user_is_active()'] LOOP
  PERFORM public.local_gap_assert(has_function_privilege('authenticated',f,'EXECUTE') AND NOT has_function_privilege('anon',f,'EXECUTE'),'existing helper ACL preserved');
 END LOOP;
 FOREACH t IN ARRAY ARRAY['classes','academic_periods'] LOOP
  PERFORM public.local_gap_assert(has_table_privilege('service_role','public.'||t,'SELECT'),'catalog server SELECT');
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   PERFORM public.local_gap_assert(NOT has_table_privilege(r,'public.'||t,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),'no broad inherited catalog privileges');
   IF r<>'service_role' THEN PERFORM public.local_gap_assert(NOT has_table_privilege(r,'public.'||t,'SELECT'),'client catalog denied');END IF;
  END LOOP;
 END LOOP;
END $$;
-- Null identity on legacy unlinked STAFF must not match SQL NULL=NULL via IS DISTINCT FROM.
INSERT INTO public.users(id,email,full_name,role,account_status) VALUES
 ('11111111-1111-4111-8111-111111111119','unlinked-review@local.invalid','Unlinked Review','STAFF','ACTIVE'),
 ('11111111-1111-4111-8111-111111111121','admin-review@local.invalid','Admin Review','ADMIN','ACTIVE');
DO $$ DECLARE u UUID:='11111111-1111-4111-8111-111111111119';s UUID:='11111111-1111-4111-8111-111111111112';a UUID:='11111111-1111-4111-8111-111111111111';BEGIN
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(u,NULL,0,0),'unlinked NULL Auth UUID rejected');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(NULL,s,0,0),'NULL user rejected');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(s,s,NULL,0),'NULL generation rejected');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(s,s,2,NULL),'NULL password auth time rejected');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''deactivate'',%L,''review_controls_01'',''req'')',s,a,jsonb_build_object('reason',E'Invalid reason\nwith controls','confirmed',true)),'INVALID_REQUEST');
 PERFORM public.local_gap_assert((SELECT account_status='ACTIVE' AND staff_access_generation=2 FROM public.users WHERE id=s),'invalid reason no status effect');
END $$;
-- Dedicated linked STAFF for deactivation/reactivation RLS, independent of other regression state.
INSERT INTO public.users(id,email,full_name,role,account_status,auth_provider_user_id) VALUES('11111111-1111-4111-8111-111111111122','session-review@local.invalid','Session Review','STAFF','ACTIVE','11111111-1111-4111-8111-111111111122');
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111122","amr":[{"method":"password","timestamp":1}]}',false);
SET ROLE authenticated;
SELECT public.local_gap_assert((SELECT count(*)=2 FROM public.projectors),'legacy STAFF compatible before status change');
RESET ROLE;
SELECT public.rpc_admin_manage_staff('11111111-1111-4111-8111-111111111122','11111111-1111-4111-8111-111111111111','deactivate','{"reason":"Final review inactive check.","confirmed":true}','review_deactivate_01','req');
SET ROLE authenticated;
SELECT public.local_gap_assert((SELECT count(*)=0 FROM public.projectors),'deactivated STAFF immediately denied operational RLS');
SELECT public.local_gap_assert((SELECT count(*)=0 FROM public.bookings),'deactivated STAFF denied booking RLS');
SELECT public.local_gap_assert((SELECT count(*)=0 FROM public.loans),'deactivated STAFF denied loan RLS');
RESET ROLE;
SELECT public.rpc_admin_manage_staff('11111111-1111-4111-8111-111111111122','11111111-1111-4111-8111-111111111111','activate','{"reason":"Final review reactivation check.","confirmed":true}','review_activate_01','req');
SET ROLE authenticated;
SELECT public.local_gap_assert((SELECT count(*)=0 FROM public.projectors),'old JWT denied even after reactivation');
RESET ROLE;
SELECT pg_sleep(1.1);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','11111111-1111-4111-8111-111111111122','amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',floor(extract(epoch FROM clock_timestamp())))))::text,false);
SET ROLE authenticated;
SELECT public.local_gap_assert((SELECT count(*)=2 FROM public.projectors),'fresh password RLS after reactivation');
RESET ROLE;
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';r JSONB;p public.academic_periods%ROWTYPE; BEGIN
 -- All legacy casing/whitespace mapped to one catalog identity, without touching historical rows.
 PERFORM public.local_gap_assert((SELECT count(*)=1 FROM public.classes WHERE lower(btrim(name))='if-legacy'),'case/whitespace legacy dedup seed');
 PERFORM public.local_gap_assert(EXISTS(SELECT 1 FROM public.komting_assignments WHERE class_name=' if-legacy ' AND status='INACTIVE'),'historical string unchanged');
 PERFORM public.local_gap_assert(EXISTS(SELECT 1 FROM public.komting_applications WHERE class_name='if-legacy' AND status='REJECTED'),'historical rejected application unchanged');
 r:=public.rpc_admin_catalog('classes',NULL,a,'{"name":"IF-REVIEW","status":"ACTIVE"}','review_replay_01','req');
 PERFORM public.local_gap_assert(r=public.rpc_admin_catalog('classes',NULL,a,'{"name":"IF-REVIEW","status":"ACTIVE"}','review_replay_01','req_replay'),'catalog replay same response');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',NULL,%L,''{"name":"IF-REVIEW-OTHER","status":"ACTIVE"}'',''review_replay_01'',''req'')',a),'IDEMPOTENCY_KEY_REUSED');
 UPDATE public.idempotency_records SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day' WHERE idempotency_key='review_replay_01';
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',NULL,%L,''{"name":"IF-REVIEW","status":"ACTIVE"}'',''review_replay_01'',''req'')',a),'IDEMPOTENCY_KEY_EXPIRED');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''academic-periods'',NULL,%L,''{"code":"REVIEW_BAD","label":"Invalid date","starts_on":"2026-02-30","ends_on":"2026-12-01","status":"ACTIVE"}'',''review_bad_date_01'',''req'')',a),'date/time field value out of range');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',NULL,%L,''{"name":"IF-X","status":"UNKNOWN"}'',''review_bad_status_01'',''req'')',a),'INVALID_REQUEST');
END $$;
SELECT 'PASS_STAFF_CATALOG_REVIEW';
-- Management snapshots must not run under unsupported transaction isolation.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT public.local_gap_error('SELECT public.rpc_admin_manage_staff(''11111111-1111-4111-8111-111111111112'',''11111111-1111-4111-8111-111111111111'',''rename'',''{"full_name":"No Snapshot Write","expected_value":"Staff Updated"}'',''review_rr_staff_01'',''req'')','TRANSACTION_CONFLICT');
SELECT public.local_gap_error('SELECT public.rpc_admin_catalog(''classes'',NULL,''11111111-1111-4111-8111-111111111111'',''{"name":"IF-NO-SNAPSHOT","status":"ACTIVE"}'',''review_rr_class_01'',''req'')','TRANSACTION_CONFLICT');
SELECT public.local_gap_error('SELECT public.rpc_komting_submit_application(''11111111-1111-4111-8111-111111111119'',''LOCAL'',''IF-LEGACY'',''applications/11111111-1111-4111-8111-111111111119/photo.png'',''req'')','TRANSACTION_CONFLICT');
COMMIT;
BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT public.local_gap_error('SELECT public.rpc_admin_catalog(''academic-periods'',NULL,''11111111-1111-4111-8111-111111111111'',''{"code":"REVIEW_SERIAL","label":"No Snapshot","starts_on":"2026-01-01","ends_on":"2026-12-31","status":"ACTIVE"}'',''review_serial_period_01'',''req'')','TRANSACTION_CONFLICT');
COMMIT;
SELECT 'PASS_STAFF_CATALOG_ISOLATION';
