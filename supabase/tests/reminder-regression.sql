DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_022' THEN RAISE EXCEPTION 'Wrong local cluster';END IF;END $$;
CREATE FUNCTION public.local_reminder_loan(label TEXT,due BOOLEAN DEFAULT true) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE b UUID; r JSONB; loan UUID; BEGIN
 b:=public.local_late_fixture(label,false);
 r:=public.rpc_staff_confirm_pickup(b,'11111111-1111-4111-8111-111111111112',encode(sha256(convert_to(label,'UTF8')),'hex'),'KOMTING');
 loan:=(r->'loan'->>'id')::uuid;
 -- Local fixture time travel only; production due time is not caller-controlled by the job.
 IF due THEN UPDATE public.bookings SET estimated_return_at=clock_timestamp()-interval '1 minute' WHERE id=b; END IF;
 RETURN loan;
END $$;
REVOKE ALL ON FUNCTION public.local_reminder_loan(TEXT,BOOLEAN) FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE l UUID; r JSONB; snapshot JSONB; future UUID; role_name TEXT; BEGIN
 l:=public.local_reminder_loan('overdue_core');future:=public.local_reminder_loan('not_overdue',false);
 SELECT jsonb_build_object('loan',to_jsonb(x),'booking',to_jsonb(b),'projector',to_jsonb(p)) INTO snapshot FROM public.loans x JOIN public.bookings b ON b.id=x.booking_id JOIN public.projectors p ON p.id=x.projector_id WHERE x.id=l;
 r:=public.rpc_enqueue_overdue_reminders(500,'req_overdue_core');
 PERFORM public.local_late_assert((r->>'queued')::int>=1,'due reminder enqueued');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:'||l::text AND event_type='LOAN_OVERDUE_REMINDER'),'one outbox');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.audit_logs WHERE entity_id=l::text AND action='LOAN_OVERDUE_REMINDER_QUEUED' AND actor_source='SYSTEM_JOB' AND actor_role='SYSTEM'),'system audit');
 PERFORM public.local_late_assert((SELECT snapshot=jsonb_build_object('loan',to_jsonb(x),'booking',to_jsonb(b),'projector',to_jsonb(p)) FROM public.loans x JOIN public.bookings b ON b.id=x.booking_id JOIN public.projectors p ON p.id=x.projector_id WHERE x.id=l),'loan/booking/unit/lifecycle unchanged');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.loan_fines WHERE loan_id=l),'no automatic fine');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:'||future::text),'future due skipped');
 UPDATE public.email_outbox SET status='SENT',sent_at=clock_timestamp() WHERE deduplication_key='loan_overdue_reminder:'||l::text;
 r:=public.rpc_enqueue_overdue_reminders(500,'req_overdue_again');
 PERFORM public.local_late_assert(r->>'queued'='0','once per loan, no recurring reminder');
 UPDATE public.email_outbox SET status='FAILED' WHERE deduplication_key='loan_overdue_reminder:'||l::text;
 r:=public.rpc_enqueue_overdue_reminders(500,'req_failed_stays_existing');
 PERFORM public.local_late_assert(r->>'queued'='0','failed delivery retried by consumer, not new producer event');
 DELETE FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:'||l::text;
 r:=public.rpc_enqueue_overdue_reminders(500,'req_outbox_retained_marker');
 PERFORM public.local_late_assert(r->>'queued'='0','immutable audit prevents reissue after outbox removal');
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  PERFORM public.local_late_assert(NOT has_function_privilege(role_name,'public.rpc_enqueue_overdue_reminders(integer,text)','EXECUTE'),'client RPC denied');
 END LOOP;
 PERFORM public.local_late_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.rpc_enqueue_overdue_reminders(integer,text)'::regprocedure),'pinned definer');
 BEGIN PERFORM public.rpc_enqueue_overdue_reminders(0,'req_bad');RAISE EXCEPTION 'Invalid accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_REMINDER:INVALID_REQUEST' THEN RAISE;END IF;END;
END $$;
CREATE FUNCTION public.local_reminder_reject() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'INJECTED_REMINDER_FAILURE';END $$;
SELECT public.local_reminder_loan('overdue_rollback');
CREATE TRIGGER reminder_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_reminder_reject();
DO $$ DECLARE l UUID; BEGIN
 SELECT id INTO l FROM public.loans WHERE booking_id=(SELECT booking_id FROM public.local_late_cases WHERE label='overdue_rollback');
 BEGIN PERFORM public.rpc_enqueue_overdue_reminders(500,'req_fault');RAISE EXCEPTION 'Expected fault';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_REMINDER_FAILURE' THEN RAISE;END IF;END;
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:'||l::text),'audit failure rolls back outbox');
END $$;
DROP TRIGGER reminder_fault ON public.audit_logs;
SELECT public.rpc_enqueue_overdue_reminders(500,'req_after_failure');
SET ROLE service_role;
SELECT public.rpc_enqueue_overdue_reminders(1,'req_role');
RESET ROLE;
SELECT 'PASS_REMINDER_CORE';
