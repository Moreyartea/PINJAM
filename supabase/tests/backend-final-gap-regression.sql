DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_024' THEN RAISE EXCEPTION 'Wrong cluster';END IF;END $$;
CREATE FUNCTION public.local_gap_assert(ok BOOLEAN,label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT %',label;END IF;END $$;
DO $$ DECLARE actor UUID:='11111111-1111-4111-8111-111111111111';staff UUID:='11111111-1111-4111-8111-111111111112';r JSONB; replay JSONB; BEGIN
 r:=public.rpc_admin_manage_staff(staff,actor,'rename','{"full_name":"Staff Updated","expected_value":"Staff"}','staff_rename_01','req_test');
 replay:=public.rpc_admin_manage_staff(staff,actor,'rename','{"full_name":"Staff Updated","expected_value":"Staff"}','staff_rename_01','req_replay');
 PERFORM public.local_gap_assert(r=replay,'name replay');
 PERFORM public.local_gap_assert((SELECT full_name='Staff Updated' AND role='STAFF' FROM public.users WHERE id=staff),'name only');
 r:=public.rpc_admin_manage_staff(staff,actor,'deactivate','{"reason":"Penonaktifan untuk pengujian lokal.","confirmed":true}','staff_deact_01','req_test');
 PERFORM public.local_gap_assert((SELECT account_status='INACTIVE' AND staff_access_generation=1 FROM public.users WHERE id=staff),'inactive');
 r:=public.rpc_admin_manage_staff(staff,actor,'activate','{"reason":"Aktivasi kembali untuk pengujian lokal.","confirmed":true}','staff_react_01','req_test');
 PERFORM public.local_gap_assert(r->>'login_required'='true','reactivation requires login');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(staff,staff,2,floor(extract(epoch FROM clock_timestamp()))::bigint-3600),'old password time denied');
END $$;
SELECT pg_sleep(1.1);
DO $$ DECLARE staff UUID:='11111111-1111-4111-8111-111111111112';claims JSONB; BEGIN
 PERFORM public.local_gap_assert(public.rpc_staff_session(staff,staff,2,floor(extract(epoch FROM clock_timestamp()))::bigint),'fresh password accepted');
 claims:=jsonb_build_object('sub',staff,'iat',floor(extract(epoch FROM clock_timestamp())),'amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',floor(extract(epoch FROM clock_timestamp()))-3600)));
 PERFORM set_config('request.jwt.claims',claims::text,true);
 PERFORM public.local_gap_assert(public.current_app_user_role() IS NULL AND NOT public.current_app_user_is_active(),'refreshed old password JWT denied by RLS helpers');
 claims:=jsonb_set(claims,'{amr}',jsonb_build_array(jsonb_build_object('method','password','timestamp',floor(extract(epoch FROM clock_timestamp())))));
 PERFORM set_config('request.jwt.claims',claims::text,true);
 PERFORM public.local_gap_assert(public.current_app_user_role()='STAFF' AND public.current_app_user_is_active(),'fresh password RLS');
END $$;
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';r JSONB;c UUID; stamp TEXT; BEGIN
 PERFORM public.local_gap_assert(EXISTS(SELECT 1 FROM public.classes WHERE name='IF-LEGACY' AND status='ACTIVE'),'legacy class catalog seed');
 r:=public.rpc_admin_catalog('classes',NULL,a,'{"name":"IF-NEW","status":"ACTIVE"}','class_create_01','req_test');
 c:=(r->'record'->>'id')::uuid;stamp:=r->'record'->>'updated_at';
 PERFORM public.rpc_admin_catalog('classes',c,a,jsonb_build_object('name','IF-NEW','status','INACTIVE','expected_updated_at',stamp),'class_inact_01','req_test');
 PERFORM public.local_gap_assert((SELECT status='INACTIVE' FROM public.classes WHERE id=c),'class lifecycle');
 r:=public.rpc_admin_catalog('academic-periods',NULL,a,'{"code":"2026_GANJIL","label":"Semester Ganjil","starts_on":"2026-08-01","ends_on":"2027-01-31","status":"ACTIVE"}','period_create_01','req_test');
 PERFORM public.local_gap_assert(r->'record'->>'code'='2026_GANJIL','period catalog');
END $$;
SELECT 'PASS_GAP_CORE';
-- Error helper executes only static local-test statements, never exposed by migration.
CREATE FUNCTION public.local_gap_error(statement TEXT,expected TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%'||expected||'%' THEN RETURN;END IF;RAISE;END;
 RAISE EXCEPTION 'Expected rejection %',expected;
END $$;
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';s UUID:='11111111-1111-4111-8111-111111111112';f TEXT;r TEXT;t TEXT; BEGIN
 FOREACH f IN ARRAY ARRAY['public.rpc_admin_manage_staff(uuid,uuid,text,jsonb,text,text)','public.rpc_admin_catalog(text,uuid,uuid,jsonb,text,text)','public.rpc_staff_session(uuid,uuid,integer,bigint)'] LOOP
  PERFORM public.local_gap_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] FROM pg_proc WHERE oid=f::regprocedure),'definer safe path and bounded lock');
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP PERFORM public.local_gap_assert(NOT has_function_privilege(r,f,'EXECUTE'),'client RPC denied');END LOOP;
  PERFORM public.local_gap_assert(has_function_privilege('service_role',f,'EXECUTE'),'service RPC allowed');
 END LOOP;
 FOREACH t IN ARRAY ARRAY['classes','academic_periods'] LOOP
  PERFORM public.local_gap_assert((SELECT relrowsecurity FROM pg_class WHERE oid=('public.'||t)::regclass),'RLS enabled');
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   PERFORM public.local_gap_assert(NOT has_table_privilege(r,'public.'||t,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),'no catalog direct DML');
  END LOOP;
  PERFORM public.local_gap_assert(NOT has_table_privilege('authenticated','public.'||t,'SELECT'),'no direct client catalog read');
 END LOOP;
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''rename'',''{"full_name":"Invalid","expected_value":"Staff Updated"}'',''reject_actor_01'',''req'')',s,s),'FORBIDDEN');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''rename'',''{"full_name":"Invalid","expected_value":"Admin"}'',''reject_admin_01'',''req'')',a,a),'NOT_FOUND');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''rename'',''{"full_name":"Invalid","expected_value":"Old"}'',''stale_staff_01'',''req'')',s,a),'STATE_CONFLICT');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''rename'',''{"full_name":"Changed","expected_value":"Staff"}'',''staff_rename_01'',''req'')',s,a),'IDEMPOTENCY_KEY_REUSED');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''activate'',''{"confirmed":true,"reason":"Already active account."}'',''double_active_01'',''req'')',s,a),'STATE_CONFLICT');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(s,a,2,floor(extract(epoch FROM clock_timestamp()))::bigint),'wrong Auth UUID denied');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(s,s,1,floor(extract(epoch FROM clock_timestamp()))::bigint),'stale generation denied');
 PERFORM public.local_gap_assert(NOT public.rpc_staff_session(s,s,2,floor(extract(epoch FROM clock_timestamp()))::bigint+3600),'future time denied');
END $$;
GRANT EXECUTE ON FUNCTION public.local_gap_assert(BOOLEAN,TEXT) TO authenticated;
-- RLS under the actual authenticated role, not only superuser helper evaluation.
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','11111111-1111-4111-8111-111111111112','iat',floor(extract(epoch FROM clock_timestamp())),'amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',floor(extract(epoch FROM clock_timestamp()))-3600)))::text,false);
SET ROLE authenticated;
SELECT public.local_gap_assert((SELECT count(*)=0 FROM public.projectors),'old STAFF JWT cannot read operational table');
RESET ROLE;
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','11111111-1111-4111-8111-111111111112','amr',jsonb_build_array(jsonb_build_object('method','password','timestamp',floor(extract(epoch FROM clock_timestamp())))))::text,false);
SET ROLE authenticated;
SELECT public.local_gap_assert((SELECT count(*)=2 FROM public.projectors),'fresh STAFF JWT operational RLS allowed');
RESET ROLE;
-- Failure at audit or final idempotency insert rolls back all business changes.
CREATE FUNCTION public.local_gap_fault() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
 IF current_setting('pinjam.gap_fault',true)='yes' THEN RAISE EXCEPTION 'INJECTED_GAP_FAULT';END IF;RETURN NEW;
END $$;
CREATE TRIGGER local_gap_audit_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_gap_fault();
CREATE TRIGGER local_gap_cache_fault BEFORE INSERT ON public.idempotency_records FOR EACH ROW EXECUTE FUNCTION public.local_gap_fault();
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';s UUID:='11111111-1111-4111-8111-111111111112';n BIGINT; BEGIN
 SELECT count(*) INTO n FROM public.audit_logs;
 PERFORM set_config('pinjam.gap_fault','yes',true);
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_manage_staff(%L,%L,''deactivate'',''{"reason":"Rollback test reason.","confirmed":true}'',''rollback_staff_01'',''req'')',s,a),'INJECTED_GAP_FAULT');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',NULL,%L,''{"name":"IF-ROLLBACK","status":"ACTIVE"}'',''rollback_class_01'',''req'')',a),'INJECTED_GAP_FAULT');
 PERFORM public.local_gap_assert((SELECT account_status='ACTIVE' AND staff_access_generation=2 FROM public.users WHERE id=s),'STAFF state and session cutoff rollback');
 PERFORM public.local_gap_assert(NOT EXISTS(SELECT 1 FROM public.classes WHERE name='IF-ROLLBACK'),'catalog insert rollback');
 PERFORM public.local_gap_assert((SELECT count(*)=n FROM public.audit_logs),'audit rollback');
 PERFORM public.local_gap_assert(NOT EXISTS(SELECT 1 FROM public.idempotency_records WHERE idempotency_key LIKE 'rollback_%'),'cache rollback');
END $$;
DROP TRIGGER local_gap_audit_fault ON public.audit_logs;
-- Now fault only final cache insert, after audit was already inserted.
DO $$ DECLARE n BIGINT; BEGIN
 SELECT count(*) INTO n FROM public.audit_logs; PERFORM set_config('pinjam.gap_fault','yes',true);
 PERFORM public.local_gap_error('SELECT public.rpc_admin_catalog(''classes'',NULL,''11111111-1111-4111-8111-111111111111'',''{"name":"IF-CACHE-ROLLBACK","status":"ACTIVE"}'',''rollback_final_01'',''req'')','INJECTED_GAP_FAULT');
 PERFORM public.local_gap_assert((SELECT count(*)=n FROM public.audit_logs),'audit rolls back with failed cache');
 PERFORM public.local_gap_assert(NOT EXISTS(SELECT 1 FROM public.classes WHERE name='IF-CACHE-ROLLBACK'),'catalog rolls back with failed cache');
END $$;
DROP TRIGGER local_gap_cache_fault ON public.idempotency_records;
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';c public.classes%ROWTYPE;r JSONB;BEGIN
 SELECT * INTO c FROM public.classes WHERE name='IF-LEGACY';
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',%L,%L,%L,''inuse_class_01'',''req'')',c.id,a,jsonb_build_object('name',c.name,'status','INACTIVE','expected_updated_at',c.updated_at)),'CLASS_IN_USE');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',%L,%L,%L,''rename_used_01'',''req'')',c.id,a,jsonb_build_object('name','RENAMED','status','ACTIVE','expected_updated_at',c.updated_at)),'CLASS_IN_USE');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',NULL,%L,''{"name":" if-legacy ","status":"ACTIVE"}'',''dup_class_01'',''req'')',a),'DUPLICATE');
 PERFORM public.local_gap_error('INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key) VALUES(''11111111-1111-4111-8111-111111111114'',''LOCAL-STUDENT'',''IF-NEW'',''offline/photo'')','CLASS_NOT_ACTIVE');
 PERFORM public.local_gap_error('INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key) VALUES(''11111111-1111-4111-8111-111111111114'',''LOCAL-STUDENT'',''IF-UNKNOWN'',''offline/photo'')','CLASS_NOT_ACTIVE');
 PERFORM public.local_gap_error('INSERT INTO public.komting_assignments(user_id,class_name,status) VALUES(''11111111-1111-4111-8111-111111111114'',''IF-NEW'',''ACTIVE'')','CLASS_NOT_ACTIVE');
 INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key,status) VALUES('11111111-1111-4111-8111-111111111114','LOCAL-STUDENT','IF-LEGACY','offline/photo','PENDING_REVIEW');
 PERFORM public.local_gap_assert((SELECT class_name='IF-LEGACY' AND status='ACTIVE' FROM public.komting_assignments WHERE user_id='11111111-1111-4111-8111-111111111113'),'legacy assignment untouched');
 -- Overlapping/multiple-active periods are independent catalog entries, never a rollover.
 r:=public.rpc_admin_catalog('academic-periods',NULL,a,'{"code":"2026_PARALLEL","label":"Periode Paralel","starts_on":"2026-08-01","ends_on":"2027-01-31","status":"ACTIVE"}','parallel_period_01','req');
 PERFORM public.local_gap_assert((SELECT count(*)=2 FROM public.academic_periods WHERE status='ACTIVE'),'no invented single active/overlap restriction');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''academic-periods'',NULL,%L,''{"code":"2026_BAD","label":"Bad Period","starts_on":"2027-01-01","ends_on":"2026-01-01","status":"ACTIVE"}'',''invalid_period_01'',''req'')',a),'INVALID_REQUEST');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',%L,%L,''{"name":"IF-OTHER","status":"ACTIVE","expected_updated_at":"2000-01-01T00:00:00Z"}'',''stale_class_01'',''req'')',c.id,a),'STATE_CONFLICT');
END $$;
SELECT 'PASS_GAP_SECURITY_ROLLBACK_CATALOG';
-- Initial activation remains exclusively in invitation/onboarding018.
INSERT INTO public.users(id,email,full_name,role,account_status,auth_provider_user_id) VALUES('11111111-1111-4111-8111-111111111115','pending@local.invalid','Pending Staff','STAFF','PENDING_VERIFICATION','11111111-1111-4111-8111-111111111115');
SELECT public.local_gap_error('SELECT public.rpc_admin_manage_staff(''11111111-1111-4111-8111-111111111115'',''11111111-1111-4111-8111-111111111111'',''activate'',''{"reason":"No onboarding bypass.","confirmed":true}'',''pending_activate_01'',''req'')','STATE_CONFLICT');
SET ROLE service_role;
SELECT public.rpc_admin_manage_staff('11111111-1111-4111-8111-111111111112','11111111-1111-4111-8111-111111111111','rename','{"full_name":"Service Role Name","expected_value":"Staff Updated"}','service_role_rename_01','req');
RESET ROLE;
-- Restore core name for deterministic concurrency cases.
UPDATE public.users SET full_name='Staff Updated' WHERE id='11111111-1111-4111-8111-111111111112';
SELECT 'PASS_GAP_ONBOARDING_BOUNDARY';
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';u UUID:='11111111-1111-4111-8111-111111111116';app UUID;BEGIN
 INSERT INTO public.users(id,email,full_name,role,account_status) VALUES(u,'komting-catalog@local.invalid','Catalog Komting','KOMTING','ACTIVE');
 PERFORM public.rpc_admin_catalog('classes',NULL,a,'{"name":"IF-APPROVAL","status":"ACTIVE"}','approval_class_01','req');
 INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key,status) VALUES(u,'LOCAL-APPROVAL','IF-APPROVAL','offline/approval','PENDING_REVIEW') RETURNING id INTO app;
 PERFORM public.rpc_admin_approve_komting_application(app,a,NULL,'req_approval_catalog');
 PERFORM public.local_gap_assert(EXISTS(SELECT 1 FROM public.komting_assignments WHERE user_id=u AND class_name='IF-APPROVAL' AND status='ACTIVE'),'MOD13 approval compatible with catalog guard');
END $$;
SELECT 'PASS_GAP_MOD13_COMPATIBILITY';
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';p public.academic_periods%ROWTYPE;r JSONB;before_assign JSONB; BEGIN
 SELECT jsonb_agg(to_jsonb(x) ORDER BY id) INTO before_assign FROM public.komting_assignments x;
 SELECT * INTO p FROM public.academic_periods WHERE code='2026_GANJIL';
 r:=public.rpc_admin_catalog('academic-periods',p.id,a,jsonb_build_object('code',p.code,'label','Periode Dinonaktifkan','starts_on','2026-08-01','ends_on','2027-01-31','status','INACTIVE','expected_updated_at',p.updated_at),'period_inactive_01','req');
 PERFORM public.local_gap_assert(r->'record'->>'status'='INACTIVE','period can be deactivated');
 PERFORM public.local_gap_assert(before_assign=(SELECT jsonb_agg(to_jsonb(x) ORDER BY id) FROM public.komting_assignments x),'no period rollover or assignment mutation');
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''academic-periods'',%L,%L,%L,''period_code_change_01'',''req'')',p.id,a,jsonb_build_object('code','DIFFERENT_CODE','label','Periode Dinonaktifkan','starts_on','2026-08-01','ends_on','2027-01-31','status','INACTIVE','expected_updated_at',r->'record'->>'updated_at')),'STATE_CONFLICT');
 UPDATE public.users SET account_status='INACTIVE' WHERE id=a;
 PERFORM public.local_gap_error(format('SELECT public.rpc_admin_catalog(''classes'',NULL,%L,''{"name":"IF-FORBIDDEN","status":"ACTIVE"}'',''inactive_admin_01'',''req'')',a),'ACCOUNT_NOT_ACTIVE');
 UPDATE public.users SET account_status='ACTIVE' WHERE id=a;
END $$;
SELECT 'PASS_GAP_PERIOD_INDEPENDENCE';
-- Submission acknowledgement must be atomic with audit/outbox, never best-effort.
INSERT INTO public.users(id,email,full_name,role,account_status) VALUES('11111111-1111-4111-8111-111111111117','atomic@local.invalid','Atomic Submit','KOMTING','ACTIVE');
CREATE TRIGGER local_gap_submit_outbox_fault BEFORE INSERT ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION public.local_gap_fault();
DO $$ DECLARE u UUID:='11111111-1111-4111-8111-111111111117';n BIGINT;r JSONB;BEGIN
 SELECT count(*) INTO n FROM public.audit_logs;PERFORM set_config('pinjam.gap_fault','yes',true);
 PERFORM public.local_gap_error(format('SELECT public.rpc_komting_submit_application(%L,''LOCAL-ATOMIC'',''IF-LEGACY'',%L,''req_atomic'')',u,'applications/'||u::text||'/photo.png'),'INJECTED_GAP_FAULT');
 PERFORM public.local_gap_assert(NOT EXISTS(SELECT 1 FROM public.komting_applications WHERE user_id=u),'outbox fault rolls back submission');
 PERFORM public.local_gap_assert((SELECT count(*)=n FROM public.audit_logs),'outbox fault rolls back audit');
 PERFORM set_config('pinjam.gap_fault','no',true);
 r:=public.rpc_komting_submit_application(u,'LOCAL-ATOMIC','IF-LEGACY','applications/'||u::text||'/photo.png','req_atomic_success');
 PERFORM public.local_gap_assert(r->>'application_type'='REPLACEMENT','replacement classification preserved');
 PERFORM public.local_gap_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='komting-app-submitted:'||(r->>'id') AND recipient='atomic@local.invalid'),'one event to DB-owned recipient');
 PERFORM public.local_gap_error(format('SELECT public.rpc_komting_submit_application(%L,''LOCAL-ATOMIC'',''IF-LEGACY'',%L,''req_duplicate'')',u,'applications/'||u::text||'/photo.png'),'APPLICATION_ALREADY_EXISTS');
 PERFORM public.local_gap_assert(NOT has_function_privilege('authenticated','public.rpc_komting_submit_application(uuid,text,text,text,text)','EXECUTE'),'no browser submission RPC');
 PERFORM public.local_gap_assert(has_function_privilege('service_role','public.rpc_komting_submit_application(uuid,text,text,text,text)','EXECUTE'),'server submission RPC');
END $$;
DROP TRIGGER local_gap_submit_outbox_fault ON public.email_outbox;
SELECT 'PASS_GAP_ATOMIC_SUBMISSION';
