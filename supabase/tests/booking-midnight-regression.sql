-- Historical observation insertion below is fixture-only, never a runtime backfill API.
DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_021' THEN RAISE EXCEPTION 'Wrong local cluster'; END IF; END $$;
CREATE FUNCTION public.local_midnight_fixture(label TEXT,midnight_status TEXT DEFAULT NULL,available_now BOOLEAN DEFAULT true,expired BOOLEAN DEFAULT true)
RETURNS UUID LANGUAGE plpgsql AS $$ DECLARE b UUID; p UUID; boundary TIMESTAMPTZ; BEGIN
 b:=public.local_late_fixture(label,expired);
 SELECT projector_id,booking_date::timestamp AT TIME ZONE 'Asia/Jakarta' INTO p,boundary FROM public.bookings WHERE id=b;
 UPDATE public.bookings SET created_at=boundary-interval '1 hour' WHERE id=b;
 IF NOT available_now THEN UPDATE public.projectors SET physical_status='INACTIVE',is_active=false WHERE id=p; END IF;
 IF midnight_status IS NOT NULL THEN
  INSERT INTO public.projector_physical_observations(projector_id,physical_status,observed_at,source)
   VALUES(p,midnight_status,boundary-interval '1 second','UPDATE');
 END IF;
 RETURN b;
END $$;
REVOKE ALL ON FUNCTION public.local_midnight_fixture(TEXT,TEXT,BOOLEAN,BOOLEAN) FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE b UUID; a UUID; missing UUID; r JSONB; before_audits BIGINT; role_name TEXT; tab TEXT; priv TEXT; BEGIN
 b:=public.local_midnight_fixture('midnight_unavailable','BORROWED',true);
 a:=public.local_midnight_fixture('midnight_available','AVAILABLE',false);
 missing:=public.local_midnight_fixture('midnight_missing',NULL,false);
 PERFORM public.local_late_fixture('midnight_same_day');
 r:=public.rpc_check_midnight_bookings(100,'req_midnight_core');
 PERFORM public.local_late_assert(r->>'cancelled'='1' AND r->>'checked_available'='1' AND r->>'needs_admin'='1','as-of evidence, not current state');
 PERFORM public.local_late_assert((SELECT status='CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_by IS NULL AND cancel_reason IS NOT NULL FROM public.bookings WHERE id=b),'system cancellation reason/time/source');
 PERFORM public.local_late_assert((SELECT revoked_at IS NOT NULL FROM public.qr_tokens WHERE booking_id=b),'cancelled QR revoked');
 PERFORM public.local_late_assert((SELECT physical_status='AVAILABLE' FROM public.projectors WHERE id=(SELECT projector_id FROM public.bookings WHERE id=b)),'never changes physical status');
 PERFORM public.local_late_assert((SELECT status='CONFIRMED' FROM public.bookings WHERE id=a),'AVAILABLE at boundary cannot be retroactively cancelled');
 PERFORM public.local_late_assert((SELECT status='CONFIRMED' FROM public.bookings WHERE id=missing),'missing evidence cannot cancel');
 PERFORM public.local_late_assert((SELECT outcome='NEEDS_ADMIN' AND observation_id IS NULL FROM public.booking_midnight_checks WHERE booking_id=missing),'missing evidence recorded for ADMIN');
 PERFORM public.local_late_assert((SELECT revoked_at IS NULL FROM public.qr_tokens WHERE booking_id=missing),'manual review leaves original QR');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.booking_midnight_checks WHERE booking_id=(SELECT booking_id FROM public.local_late_cases WHERE label='midnight_same_day')),'same-day booking not checked retroactively');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='booking_cancelled:'||b::text AND payload->>'cancel_reason' IS NOT NULL),'cancel outbox once, correct template field');
 SELECT count(*) INTO before_audits FROM public.audit_logs WHERE entity_type='BOOKING';
 r:=public.rpc_check_midnight_bookings(100,'req_midnight_replay');
 PERFORM public.local_late_assert(r->>'cancelled'='0' AND r->>'needs_admin'='0' AND r->>'checked_available'='0','idempotent midnight decision');
 PERFORM public.local_late_assert((SELECT count(*)=before_audits FROM public.audit_logs WHERE entity_type='BOOKING'),'no duplicate business audit');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='booking_cancelled:'||b::text),'no duplicate cancellation email');
 FOREACH tab IN ARRAY ARRAY['projector_physical_observations','booking_midnight_checks'] LOOP
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   FOREACH priv IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
    PERFORM public.local_late_assert(NOT has_table_privilege(role_name,'public.'||tab,priv),'no direct writes to evidence');
   END LOOP;
   IF role_name<>'service_role' THEN PERFORM public.local_late_assert(NOT has_table_privilege(role_name,'public.'||tab,'SELECT'),'no client evidence access'); END IF;
  END LOOP;
  PERFORM public.local_late_assert((SELECT relrowsecurity FROM pg_class WHERE oid=('public.'||tab)::regclass),'evidence RLS');
 END LOOP;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  PERFORM public.local_late_assert(NOT has_function_privilege(role_name,'public.rpc_check_midnight_bookings(integer,text)','EXECUTE'),'client cannot run midnight worker');
 END LOOP;
 PERFORM public.local_late_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.record_projector_physical_observation()'::regprocedure),'secure internal observation trigger');
 PERFORM public.local_late_assert(NOT has_function_privilege('service_role','public.record_projector_physical_observation()','EXECUTE'),'no public history RPC');
 BEGIN UPDATE public.projector_physical_observations SET observed_at=observed_at-interval '1 day'; RAISE EXCEPTION 'Evidence edit accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.booking_midnight_checks; RAISE EXCEPTION 'Decision delete accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Outbox failure rolls back cancellation, revocation, decision and audit together.
SELECT public.local_midnight_fixture('midnight_rollback','BORROWED');
CREATE TRIGGER midnight_test_fault BEFORE INSERT ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION public.local_expiry_reject();
DO $$ DECLARE b UUID; BEGIN
 SELECT booking_id INTO b FROM public.local_late_cases WHERE label='midnight_rollback';
 BEGIN PERFORM public.rpc_check_midnight_bookings(100,'req_midnight_failure');RAISE EXCEPTION 'Expected fault';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_EXPIRY_FAILURE' THEN RAISE;END IF;END;
 PERFORM public.local_late_assert((SELECT status='CONFIRMED' FROM public.bookings WHERE id=b),'cancel rollback');
 PERFORM public.local_late_assert((SELECT revoked_at IS NULL FROM public.qr_tokens WHERE booking_id=b),'QR revocation rollback');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.booking_midnight_checks WHERE booking_id=b),'decision rollback');
END $$;
DROP TRIGGER midnight_test_fault ON public.email_outbox;
SELECT public.rpc_check_midnight_bookings(100,'req_midnight_after_failure');
-- Trigger writes history under its owner even when original caller has SELECT only on evidence.
SET ROLE service_role;
UPDATE public.projectors SET physical_status='INACTIVE',is_active=false WHERE id=(SELECT projector_id FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='midnight_unavailable'));
SELECT public.rpc_check_midnight_bookings(100,'req_midnight_service');
RESET ROLE;
DO $$ DECLARE req TEXT; BEGIN
 FOREACH req IN ARRAY ARRAY['','   ',repeat('a',201),repeat(' ',201)||'req'] LOOP
  BEGIN PERFORM public.rpc_check_midnight_bookings(1,req);RAISE EXCEPTION 'Invalid midnight request_id accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_EXPIRY:INVALID_REQUEST' THEN RAISE;END IF;END;
  BEGIN PERFORM public.rpc_expire_bookings(1,req);RAISE EXCEPTION 'Invalid expiry request_id accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_EXPIRY:INVALID_REQUEST' THEN RAISE;END IF;END;
 END LOOP;
END $$;
DO $$ BEGIN
 BEGIN TRUNCATE public.booking_midnight_checks;RAISE EXCEPTION 'Checkpoint truncate accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN TRUNCATE public.projector_physical_observations CASCADE;RAISE EXCEPTION 'History cascade truncate accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
SELECT 'PASS_MIDNIGHT_CORE';
