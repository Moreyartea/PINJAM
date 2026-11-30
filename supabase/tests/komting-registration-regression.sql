-- Only for the private Unix-socket cluster created by run-komting-registration-local.mjs.
DO $$ BEGIN
 IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_025' THEN RAISE EXCEPTION 'Refusing nonlocal registration regression';END IF;
END $$;
CREATE FUNCTION pg_temp.ok(v BOOLEAN,m TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN IF v IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'FAILED: %',m;END IF;END $$;
CREATE FUNCTION pg_temp.denied(s TEXT,expected TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE s;EXCEPTION WHEN OTHERS THEN IF position(expected in SQLERRM)>0 THEN RETURN;END IF;RAISE;END;
 RAISE EXCEPTION 'Expected denial %',expected;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('11111111-1111-4111-8111-111111111111','new@local.invalid',clock_timestamp()),
 ('11111111-1111-4111-8111-111111111112','unverified@local.invalid',NULL),
 ('11111111-1111-4111-8111-111111111113','admin@local.invalid',clock_timestamp()),
 ('11111111-1111-4111-8111-111111111114','reserved@local.invalid',clock_timestamp()),
 ('11111111-1111-4111-8111-111111111115','concurrent@local.invalid',clock_timestamp()),
 ('11111111-1111-4111-8111-111111111116','rollback@local.invalid',clock_timestamp());
INSERT INTO public.users(id,auth_provider_user_id,email,full_name,role,account_status) VALUES
 ('11111111-1111-4111-8111-111111111113','11111111-1111-4111-8111-111111111113','admin@local.invalid','Admin','ADMIN','ACTIVE'),
 ('11111111-1111-4111-8111-111111111114',NULL,'reserved@local.invalid','Reserved Staff','STAFF','PENDING_VERIFICATION');
INSERT INTO public.classes(name,status) VALUES('IF-UAT','ACTIVE'),('IF-OFF','INACTIVE');
SELECT pg_temp.denied($q$SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111112','Unverified','req')$q$,'EMAIL_NOT_VERIFIED');
SELECT pg_temp.denied($q$SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111113','Escalation','req')$q$,'FORBIDDEN');
SELECT pg_temp.denied($q$SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111114','Takeover','req')$q$,'FORBIDDEN');
SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111111','New candidate','req');
SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111111','Changed name','req-replay');
SELECT pg_temp.ok((SELECT account_status='PENDING_VERIFICATION' AND role='KOMTING' AND full_name='New candidate' FROM public.users WHERE auth_provider_user_id='11111111-1111-4111-8111-111111111111'),'pending-only idempotent provisioning');
DO $$ DECLARE u UUID;f TEXT;r TEXT;a UUID;BEGIN
 SELECT id INTO u FROM public.users WHERE auth_provider_user_id='11111111-1111-4111-8111-111111111111';
 PERFORM pg_temp.denied(format('SELECT public.rpc_komting_submit_application(%L,''NIM001'',''IF-UAT'',%L,''req'')',u,'applications/'||u||'/test.jpg'),'ACCOUNT_NOT_ACTIVE');
 PERFORM pg_temp.denied(format('SELECT public.rpc_komting_registration_application(%L,''NIM001'',''IF-OFF'',%L,''req'')',u,'applications/'||u||'/test.jpg'),'CLASS_NOT_ACTIVE');
 PERFORM public.rpc_komting_registration_application(u,'NIM001','IF-UAT','applications/'||u||'/test.jpg','req');
 PERFORM pg_temp.denied(format('SELECT public.rpc_komting_registration_application(%L,''NIM001'',''IF-UAT'',%L,''req'')',u,'applications/'||u||'/test.jpg'),'APPLICATION_ALREADY_EXISTS');
 PERFORM pg_temp.ok((SELECT account_status='PENDING_VERIFICATION' FROM public.users WHERE id=u),'submission does not activate');
 SELECT id INTO a FROM public.komting_applications WHERE user_id=u;
 PERFORM pg_temp.ok((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='komting-app-submitted:'||a::text),'single acknowledgement outbox');
 PERFORM public.rpc_admin_approve_komting_application(a,'11111111-1111-4111-8111-111111111113',NULL,'admin-approve');
 PERFORM pg_temp.ok((SELECT account_status='ACTIVE' FROM public.users WHERE id=u),'ADMIN approval activates');
 PERFORM pg_temp.ok((SELECT count(*)=1 FROM public.komting_assignments WHERE user_id=u AND status='ACTIVE'),'ADMIN creates assignment');
 FOREACH f IN ARRAY ARRAY['public.rpc_komting_registration_profile(uuid,text,text)','public.rpc_komting_registration_application(uuid,text,text,text,text)'] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   PERFORM pg_temp.ok(NOT has_function_privilege(r,f,'EXECUTE'),'client RPC denied');
  END LOOP;
  PERFORM pg_temp.ok(has_function_privilege('service_role',f,'EXECUTE'),'service RPC granted');
  PERFORM pg_temp.ok((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] FROM pg_proc WHERE oid=f::regprocedure),'definer safe configuration');
 END LOOP;
END $$;
CREATE FUNCTION public.local_registration_fault() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
 IF current_setting('pinjam.reg_fault',true)='on' THEN RAISE EXCEPTION 'INJECTED_REGISTRATION_FAULT';END IF;RETURN NEW;
END $$;
CREATE TRIGGER registration_audit_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_registration_fault();
DO $$ BEGIN
 PERFORM set_config('pinjam.reg_fault','on',true);
 PERFORM pg_temp.denied($q$SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111116','Rollback','req')$q$,'INJECTED_REGISTRATION_FAULT');
 PERFORM pg_temp.ok(NOT EXISTS(SELECT 1 FROM public.users WHERE email='rollback@local.invalid'),'profile rollback with audit');
END $$;

SELECT public.rpc_komting_registration_profile('11111111-1111-4111-8111-111111111116','Rollback candidate','req');
CREATE TRIGGER registration_outbox_fault BEFORE INSERT ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION public.local_registration_fault();
DO $$ DECLARE u UUID;n BIGINT;BEGIN
 SELECT id INTO u FROM public.users WHERE auth_provider_user_id='11111111-1111-4111-8111-111111111116';
 SELECT count(*) INTO n FROM public.audit_logs;
 PERFORM set_config('pinjam.reg_fault','on',true);
 PERFORM pg_temp.denied(format('SELECT public.rpc_komting_registration_application(%L,''NIM006'',''IF-UAT'',%L,''fault'')',u,'applications/'||u||'/test.jpg'),'INJECTED_REGISTRATION_FAULT');
 PERFORM pg_temp.ok(NOT EXISTS(SELECT 1 FROM public.komting_applications WHERE user_id=u),'application rollback');
 PERFORM pg_temp.ok((SELECT count(*)=n FROM public.audit_logs),'audit rollback');
 PERFORM set_config('pinjam.reg_fault','off',true);
 UPDATE auth.users SET email_confirmed_at=NULL WHERE id='11111111-1111-4111-8111-111111111116';
 PERFORM pg_temp.denied(format('SELECT public.rpc_komting_registration_application(%L,''NIM006'',''IF-UAT'',%L,''fault'')',u,'applications/'||u||'/test.jpg'),'EMAIL_NOT_VERIFIED');
 PERFORM pg_temp.ok(NOT has_table_privilege('authenticated','public.users','INSERT,UPDATE,DELETE'),'no direct profile escalation');
END $$;
