DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_022' THEN RAISE EXCEPTION 'Wrong cluster';END IF;END $$;
DO $$ DECLARE f TEXT; role_name TEXT; n INTEGER; rid TEXT; BEGIN
 FOREACH f IN ARRAY ARRAY['rpc_enqueue_pickup_reminders','rpc_enqueue_overdue_reminders'] LOOP
  PERFORM public.local_late_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] FROM pg_proc WHERE oid=('public.'||f||'(integer,text)')::regprocedure),'pinned RPC definer/timeout');
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
   PERFORM public.local_late_assert(NOT has_function_privilege(role_name,'public.'||f||'(integer,text)','EXECUTE'),'no client execute');
  END LOOP;
  PERFORM public.local_late_assert(has_function_privilege('service_role','public.'||f||'(integer,text)','EXECUTE'),'service execute');
  FOREACH n IN ARRAY ARRAY[NULL::int,0,501] LOOP
   BEGIN EXECUTE format('SELECT public.%I($1,$2)',f) USING n,'req_review';RAISE EXCEPTION 'Invalid size accepted';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_REMINDER:INVALID_REQUEST' THEN RAISE;END IF;END;
  END LOOP;
  FOREACH rid IN ARRAY ARRAY[NULL::text,'','  ',repeat('a',201),repeat(' ',201)||'req'] LOOP
   BEGIN EXECUTE format('SELECT public.%I($1,$2)',f) USING 1,rid;RAISE EXCEPTION 'Invalid request ID accepted';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_REMINDER:INVALID_REQUEST' THEN RAISE;END IF;END;
  END LOOP;
 END LOOP;
END $$;
CREATE FUNCTION public.local_review_summary_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.action IN ('LOAN_OVERDUE_REMINDER_BATCH_COMPLETED','BOOKING_PICKUP_REMINDER_BATCH_COMPLETED') THEN RAISE EXCEPTION 'INJECTED_SUMMARY_FAILURE';END IF;RETURN NEW;
END $$;
SELECT public.local_reminder_loan('review_summary_overdue');
SELECT public.local_pickup_reminder_fixture('review_summary_pickup');
CREATE TRIGGER review_summary_failure BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_review_summary_failure();
DO $$ DECLARE f TEXT; before_count BIGINT; BEGIN
 SELECT count(*) INTO before_count FROM public.audit_logs;
 FOREACH f IN ARRAY ARRAY['rpc_enqueue_pickup_reminders','rpc_enqueue_overdue_reminders'] LOOP
  BEGIN EXECUTE format('SELECT public.%I(500,$1)',f) USING 'req_summary_failure';RAISE EXCEPTION 'Expected fault';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_SUMMARY_FAILURE' THEN RAISE;END IF;END;
 END LOOP;
 PERFORM public.local_late_assert((SELECT count(*)=before_count FROM public.audit_logs),'all business audit rolled back');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.email_outbox e JOIN public.local_late_cases c ON e.deduplication_key='booking_pickup_reminder:'||c.booking_id::text WHERE c.label='review_summary_pickup'),'pickup outbox rollback after final summary');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.email_outbox e JOIN public.loans l ON e.deduplication_key='loan_overdue_reminder:'||l.id::text JOIN public.local_late_cases c ON c.booking_id=l.booking_id WHERE c.label='review_summary_overdue'),'overdue outbox rollback after final summary');
END $$;
DROP TRIGGER review_summary_failure ON public.audit_logs;
SET ROLE service_role;
SELECT public.rpc_enqueue_pickup_reminders(500,'req_review_service');
SELECT public.rpc_enqueue_overdue_reminders(500,'req_review_service');
RESET ROLE;
SELECT 'PASS_REMINDER_REVIEW';
