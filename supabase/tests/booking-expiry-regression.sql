-- Only fresh private cluster created by run-booking-expiry-local.mjs.
DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_021' THEN RAISE EXCEPTION 'Wrong local cluster'; END IF; END $$;
DO $$ DECLARE b UUID; r JSONB; audits BIGINT; emails BIGINT; qr JSONB; unit JSONB; role_name TEXT;
BEGIN
 b:=public.local_late_fixture('core_due');
 PERFORM public.local_late_fixture('core_not_due',false);
 SELECT to_jsonb(q) INTO qr FROM public.qr_tokens q WHERE booking_id=b;
 SELECT to_jsonb(p) INTO unit FROM public.projectors p JOIN public.bookings x ON x.projector_id=p.id WHERE x.id=b;
 r:=public.rpc_expire_bookings(500,'req_core_expiry');
 PERFORM public.local_late_assert((r->>'expired')::int=2,'existing and newly due bookings expired');
 PERFORM public.local_late_assert((SELECT status='EXPIRED' AND cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL FROM public.bookings WHERE id=b),'expiry distinct from cancellation');
 PERFORM public.local_late_assert((SELECT to_jsonb(q)=qr FROM public.qr_tokens q WHERE booking_id=b),'original QR unchanged/nonrevoked');
 PERFORM public.local_late_assert((SELECT to_jsonb(p)=unit FROM public.projectors p JOIN public.bookings x ON x.projector_id=p.id WHERE x.id=b),'no unit/lifecycle mutation');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.loans WHERE booking_id=b),'no auto handover');
 PERFORM public.local_late_assert((SELECT status='CONFIRMED' FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='core_not_due')),'future window unaffected');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.audit_logs WHERE entity_id=b::text AND action='BOOKING_EXPIRED' AND actor_user_id IS NULL AND actor_role='SYSTEM' AND actor_source='SYSTEM_JOB' AND before_data->>'status'='CONFIRMED' AND after_data->>'status'='EXPIRED' AND reason IS NOT NULL),'audit system before/after');
 SELECT count(*) INTO audits FROM public.audit_logs WHERE action='BOOKING_EXPIRED';
 SELECT count(*) INTO emails FROM public.email_outbox WHERE event_type='BOOKING_EXPIRED';
 r:=public.rpc_expire_bookings(500,'req_core_retry');
 PERFORM public.local_late_assert((r->>'expired')::int=0,'idempotent business retry');
 PERFORM public.local_late_assert((SELECT count(*)=audits FROM public.audit_logs WHERE action='BOOKING_EXPIRED'),'no duplicate business audit');
 PERFORM public.local_late_assert((SELECT count(*)=emails FROM public.email_outbox WHERE event_type='BOOKING_EXPIRED'),'no duplicate email');
 PERFORM public.local_late_assert((SELECT count(*)=2 FROM public.audit_logs WHERE action='BOOKING_EXPIRY_BATCH_COMPLETED'),'each execution durable summary');
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  PERFORM public.local_late_assert(NOT has_function_privilege(role_name,'public.rpc_expire_bookings(integer,text)','EXECUTE'),'client cannot run worker');
 END LOOP;
 PERFORM public.local_late_assert(has_function_privilege('service_role','public.rpc_expire_bookings(integer,text)','EXECUTE'),'server role may run worker');
 PERFORM public.local_late_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] FROM pg_proc WHERE oid='public.rpc_expire_bookings(integer,text)'::regprocedure),'pinned definer path/timeout');
 BEGIN PERFORM public.rpc_expire_bookings(NULL,'req_invalid'); RAISE EXCEPTION 'NULL batch accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_EXPIRY:INVALID_REQUEST' THEN RAISE;END IF;END;
 BEGIN PERFORM public.rpc_expire_bookings(501,'req_invalid'); RAISE EXCEPTION 'oversize batch accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_EXPIRY:INVALID_REQUEST' THEN RAISE;END IF;END;
 BEGIN PERFORM public.rpc_expire_bookings(100,NULL); RAISE EXCEPTION 'NULL request accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_EXPIRY:INVALID_REQUEST' THEN RAISE;END IF;END;
 -- Stable transaction clock would be wrong: statement clock moves after actual wall-clock threshold.
 b:=public.local_late_fixture('clock_boundary',false);
 UPDATE public.bookings SET pickup_window_end_at=clock_timestamp()+interval '0.1 seconds' WHERE id=b;
 PERFORM pg_sleep(0.2);r:=public.rpc_expire_bookings(500,'req_boundary');
 PERFORM public.local_late_assert((SELECT status='EXPIRED' FROM public.bookings WHERE id=b),'clock_timestamp not transaction now');
 -- Bound batching and progress.
 PERFORM public.local_late_fixture('batch_a');PERFORM public.local_late_fixture('batch_b');
 r:=public.rpc_expire_bookings(1,'req_batch_1');
 PERFORM public.local_late_assert((r->>'expired')::int=1 AND (r->>'has_more')::boolean,'bounded batch reports backlog');
 r:=public.rpc_expire_bookings(1,'req_batch_2');
 PERFORM public.local_late_assert((r->>'expired')::int=1 AND NOT (r->>'has_more')::boolean,'backlog drained');
END $$;
-- Errors after business mutation must roll back entire batch, including any previous booking in batch.
CREATE FUNCTION public.local_expiry_reject() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'INJECTED_EXPIRY_FAILURE';END $$;
SELECT public.local_late_fixture('rollback_expiry');
CREATE TRIGGER local_expiry_fault BEFORE INSERT ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION public.local_expiry_reject();
DO $$ DECLARE audits BIGINT; BEGIN
 SELECT count(*) INTO audits FROM public.audit_logs;
 BEGIN PERFORM public.rpc_expire_bookings(500,'req_injected_failure'); RAISE EXCEPTION 'Failure injection unused';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_EXPIRY_FAILURE' THEN RAISE;END IF;END;
 PERFORM public.local_late_assert((SELECT status='CONFIRMED' FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='rollback_expiry')),'status rollback on outbox failure');
 PERFORM public.local_late_assert((SELECT count(*)=audits FROM public.audit_logs),'business audit rollback');
END $$;
DROP TRIGGER local_expiry_fault ON public.email_outbox;
SELECT public.rpc_expire_bookings(500,'req_post_failure');
SET ROLE service_role;
SELECT public.rpc_expire_bookings(1,'req_service_role');
RESET ROLE;
SELECT 'PASS_EXPIRY_CORE';
