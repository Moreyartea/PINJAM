DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_022' THEN RAISE EXCEPTION 'Wrong local cluster';END IF;END $$;
CREATE FUNCTION public.local_pickup_reminder_fixture(label TEXT,offset_by INTERVAL DEFAULT interval '10 minutes') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE b UUID; starts TIMESTAMPTZ:=clock_timestamp()+offset_by; BEGIN
 b:=public.local_late_fixture(label,false);
 UPDATE public.bookings SET booking_date=(starts AT TIME ZONE 'Asia/Jakarta')::date,
  start_time=(starts AT TIME ZONE 'Asia/Jakarta')::time,estimated_return_at=starts+interval '30 minutes',
  pickup_window_start_at=starts-interval '30 minutes',pickup_window_end_at=starts+interval '15 minutes' WHERE id=b;
 UPDATE public.qr_tokens SET expires_at=starts+interval '15 minutes' WHERE booking_id=b;
 RETURN b;
END $$;
REVOKE ALL ON FUNCTION public.local_pickup_reminder_fixture(TEXT,INTERVAL) FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE b UUID; r JSONB; original JSONB; other UUID; role_name TEXT; BEGIN
 b:=public.local_pickup_reminder_fixture('pickup_due');
 SELECT to_jsonb(x) INTO original FROM public.bookings x WHERE id=b;
 PERFORM public.local_pickup_reminder_fixture('pickup_too_early',interval '40 minutes');
 PERFORM public.local_pickup_reminder_fixture('pickup_already_started',interval '-1 minute');
 other:=public.local_pickup_reminder_fixture('pickup_cancelled');
 PERFORM public.rpc_komting_cancel_booking(other,(SELECT komting_id FROM public.bookings WHERE id=other),'Local cancel before reminder.');
 other:=public.local_pickup_reminder_fixture('pickup_fulfilled');
 PERFORM public.rpc_staff_confirm_pickup(other,'11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('pickup_fulfilled','UTF8')),'hex'),'KOMTING');
 other:=public.local_pickup_reminder_fixture('pickup_expired');UPDATE public.bookings SET status='EXPIRED' WHERE id=other;
 r:=public.rpc_enqueue_pickup_reminders(500,'req_pickup_core');
 PERFORM public.local_late_assert(r->>'queued'='1','only confirmed within30min before start');
 PERFORM public.local_late_assert((SELECT to_jsonb(x)=original FROM public.bookings x WHERE id=b),'reminder does not mutate booking');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='booking_pickup_reminder:'||b::text AND event_type='BOOKING_PICKUP_REMINDER' AND payload->>'pickup_window_start_at' IS NOT NULL),'one reminder with actual pickup window');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.audit_logs WHERE entity_id=b::text AND action='BOOKING_PICKUP_REMINDER_QUEUED' AND after_data->>'lead_minutes'='30'),'approved policy audited');
 UPDATE public.email_outbox SET status='SENT',sent_at=clock_timestamp() WHERE deduplication_key='booking_pickup_reminder:'||b::text;
 r:=public.rpc_enqueue_pickup_reminders(500,'req_pickup_replay');PERFORM public.local_late_assert(r->>'queued'='0','SENT does not requeue');
 DELETE FROM public.email_outbox WHERE deduplication_key='booking_pickup_reminder:'||b::text;
 r:=public.rpc_enqueue_pickup_reminders(500,'req_pickup_after_purge');PERFORM public.local_late_assert(r->>'queued'='0','audit marker deduplicates after outbox purge');
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  PERFORM public.local_late_assert(NOT has_function_privilege(role_name,'public.rpc_enqueue_pickup_reminders(integer,text)','EXECUTE'),'client cannot enqueue reminders');
 END LOOP;
 PERFORM public.local_late_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.rpc_enqueue_pickup_reminders(integer,text)'::regprocedure),'secure path');
 PERFORM public.local_pickup_reminder_fixture('pickup_batch_a');PERFORM public.local_pickup_reminder_fixture('pickup_batch_b');
 r:=public.rpc_enqueue_pickup_reminders(1,'req_pickup_batch1');PERFORM public.local_late_assert(r->>'queued'='1' AND (r->>'has_more')::boolean,'bounded batch');
 r:=public.rpc_enqueue_pickup_reminders(1,'req_pickup_batch2');PERFORM public.local_late_assert(r->>'queued'='1' AND NOT (r->>'has_more')::boolean,'backlog drain');
 b:=public.local_pickup_reminder_fixture('pickup_elapsed_during_transaction',interval '0.1 seconds');
 PERFORM pg_sleep(0.2);r:=public.rpc_enqueue_pickup_reminders(500,'req_pickup_clock');
 PERFORM public.local_late_assert(r->>'queued'='0','no catch-up after start; clock not tx now');
END $$;
SELECT public.local_pickup_reminder_fixture('pickup_rollback');
CREATE TRIGGER pickup_reminder_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_reminder_reject();
DO $$ DECLARE b UUID;BEGIN
 SELECT booking_id INTO b FROM public.local_late_cases WHERE label='pickup_rollback';
 BEGIN PERFORM public.rpc_enqueue_pickup_reminders(500,'req_pickup_fault');RAISE EXCEPTION 'Expected fault';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_REMINDER_FAILURE' THEN RAISE;END IF;END;
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE deduplication_key='booking_pickup_reminder:'||b::text),'audit fault rolls back queue');
END $$;
DROP TRIGGER pickup_reminder_fault ON public.audit_logs;
SELECT public.rpc_enqueue_pickup_reminders(500,'req_pickup_after_fault');
SET ROLE service_role;
SELECT public.rpc_enqueue_pickup_reminders(1,'req_pickup_role');
RESET ROLE;
SELECT 'PASS_PICKUP_REMINDER_CORE';
-- Exercise the official booking creation RPC for a reservation confirmed only10minutes before start.
DO $$ DECLARE u UUID:=gen_random_uuid();p UUID:=gen_random_uuid(); b UUID; r JSONB; starts TIMESTAMPTZ:=clock_timestamp()+interval '10 minutes'; BEGIN
 INSERT INTO public.users(id,email,full_name,role,account_status) VALUES(u,'short-lead@local.invalid','Local short lead','KOMTING','ACTIVE');
 INSERT INTO public.komting_assignments(user_id,class_name,status,started_at) VALUES(u,'LOCAL-OFFICIAL-SHORT-LEAD','ACTIVE',clock_timestamp());
 INSERT INTO public.projectors(id,asset_code,name,physical_status) VALUES(p,'LOCAL-OFFICIAL-SHORT-LEAD','Local official short lead','AVAILABLE');
 r:=public.rpc_komting_create_booking(u,p,(starts AT TIME ZONE 'Asia/Jakarta')::date,(starts AT TIME ZONE 'Asia/Jakarta')::time,
  LEAST(starts+interval '30 minutes',(((starts AT TIME ZONE 'Asia/Jakarta')::date+time '23:59:59.999999') AT TIME ZONE 'Asia/Jakarta')),
  '{"closes_at":"23:59:59","timezone":"Asia/Jakarta"}',starts-interval '30 minutes',starts+interval '15 minutes',repeat('c',64),starts+interval '15 minutes','req_official_short_lead');
 b:=(r->>'id')::uuid;
 PERFORM public.local_late_assert((SELECT created_at>start_at-interval '30 minutes' AND status='CONFIRMED' FROM public.bookings WHERE id=b),'official short-lead confirmation');
 PERFORM public.rpc_enqueue_pickup_reminders(500,'req_official_pickup');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='booking_pickup_reminder:'||b::text),'official short-lead booking receives reminder immediately');
END $$;
