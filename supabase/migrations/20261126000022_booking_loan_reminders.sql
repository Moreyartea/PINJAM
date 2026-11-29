-- DRAFT022, local only. Dependencies001–021. PRD7.12/FR-023 first-overdue reminder.
-- Approved pickup policy: once within [start_at-30min,start_at), no catch-up after start.
-- No email dispatch, recurring overdue policy, state transition, fine, or baseline backfill.
BEGIN;
CREATE FUNCTION public.rpc_enqueue_overdue_reminders(p_batch_size INTEGER,p_request_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE l public.loans%ROWTYPE; b public.bookings%ROWTYPE; n TIMESTAMPTZ; queued INTEGER:=0;
 outbox_id UUID; audit_id UUID; remaining BOOLEAN;
BEGIN
 IF p_batch_size IS NULL OR p_batch_size NOT BETWEEN 1 AND 500 OR p_request_id IS NULL
  OR length(p_request_id) NOT BETWEEN 1 AND 200 OR btrim(p_request_id)='' THEN
  RAISE EXCEPTION 'PINJAM_REMINDER:INVALID_REQUEST';
 END IF;
 -- Fresh audit-marker reads require READ COMMITTED; reject old snapshots rather than risk reissue after outbox purge.
 IF pg_catalog.current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
  RAISE EXCEPTION 'PINJAM_REMINDER:TRANSACTION_CONFLICT';
 END IF;
 FOR l IN SELECT x.* FROM public.loans x JOIN public.bookings due_booking ON due_booking.id=x.booking_id
  WHERE x.status='ACTIVE' AND due_booking.estimated_return_at<clock_timestamp()
   AND NOT EXISTS(SELECT 1 FROM public.email_outbox e WHERE e.deduplication_key='loan_overdue_reminder:'||x.id::text)
   AND NOT EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.entity_type='LOAN' AND a.entity_id=x.id::text AND a.action='LOAN_OVERDUE_REMINDER_QUEUED')
  ORDER BY due_booking.estimated_return_at,x.id LIMIT p_batch_size FOR UPDATE OF x SKIP LOCKED
 LOOP
  -- Return and MOD14 use loan->booking order. Due time is read only after both locks.
  SELECT * INTO b FROM public.bookings WHERE id=l.booking_id FOR UPDATE;
  n:=clock_timestamp();
  IF l.status<>'ACTIVE' OR b.estimated_return_at>=n THEN CONTINUE; END IF;
  -- Audit is the persistent once-per-loan marker, even if an outbox retention job later removes the row.
  IF EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.entity_type='LOAN' AND a.entity_id=l.id::text AND a.action='LOAN_OVERDUE_REMINDER_QUEUED') THEN CONTINUE; END IF;
  INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
  SELECT 'LOAN_OVERDUE_REMINDER',u.email,jsonb_build_object('loan_id',l.id,'booking_code',b.booking_code,
    'estimated_return_at',b.estimated_return_at,'reminded_at',n), 'loan_overdue_reminder:'||l.id::text
  FROM public.users u WHERE u.id=l.komting_id
  ON CONFLICT(deduplication_key) DO NOTHING RETURNING id INTO outbox_id;
  -- Atomic deduplication remains authoritative even if the cursor snapshot was stale.
  IF NOT FOUND THEN CONTINUE; END IF;
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
   after_data,reason,request_id,created_at)
  VALUES(NULL,'SYSTEM','SYSTEM_JOB','LOAN_OVERDUE_REMINDER_QUEUED','LOAN',l.id::text,
   jsonb_build_object('outbox_id',outbox_id,'estimated_return_at',b.estimated_return_at,'reminded_at',n),
   'Pengingat pertama setelah estimasi pengembalian terlewati; loan tetap ACTIVE.',p_request_id,n);
  queued:=queued+1;
 END LOOP;
 n:=clock_timestamp();
 SELECT EXISTS(SELECT 1 FROM public.loans x JOIN public.bookings due_booking ON due_booking.id=x.booking_id
  WHERE x.status='ACTIVE' AND due_booking.estimated_return_at<n
  AND NOT EXISTS(SELECT 1 FROM public.email_outbox e WHERE e.deduplication_key='loan_overdue_reminder:'||x.id::text)
   AND NOT EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.entity_type='LOAN' AND a.entity_id=x.id::text AND a.action='LOAN_OVERDUE_REMINDER_QUEUED')) INTO remaining;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
  after_data,reason,request_id,created_at)
 VALUES(NULL,'SYSTEM','SYSTEM_JOB','LOAN_OVERDUE_REMINDER_BATCH_COMPLETED','SYSTEM_JOB',p_request_id,
  jsonb_build_object('queued',queued,'batch_size',p_batch_size,'has_more',remaining),
  'Eksekusi producer overdue reminder selesai.',p_request_id,n) RETURNING id INTO audit_id;
 RETURN jsonb_build_object('queued',queued,'batch_size',p_batch_size,'has_more',remaining,
  'server_time',n,'job_audit_log_id',audit_id);
END $$;
REVOKE ALL ON FUNCTION public.rpc_enqueue_overdue_reminders(INTEGER,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_enqueue_overdue_reminders(INTEGER,TEXT) TO service_role;

CREATE FUNCTION public.rpc_enqueue_pickup_reminders(p_batch_size INTEGER,p_request_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE booking public.bookings%ROWTYPE; n TIMESTAMPTZ; queued INTEGER:=0;
 outbox_id UUID; audit_id UUID; remaining BOOLEAN;
BEGIN
 IF p_batch_size IS NULL OR p_batch_size NOT BETWEEN 1 AND 500 OR p_request_id IS NULL
  OR length(p_request_id) NOT BETWEEN 1 AND 200 OR btrim(p_request_id)='' THEN
  RAISE EXCEPTION 'PINJAM_REMINDER:INVALID_REQUEST';
 END IF;
 -- Fresh audit-marker reads require READ COMMITTED; reject old snapshots rather than risk reissue after outbox purge.
 IF pg_catalog.current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
  RAISE EXCEPTION 'PINJAM_REMINDER:TRANSACTION_CONFLICT';
 END IF;
 FOR booking IN SELECT x.* FROM public.bookings x
  WHERE x.status='CONFIRMED' AND x.start_at>clock_timestamp() AND x.start_at-interval '30 minutes'<=clock_timestamp()
   AND NOT EXISTS(SELECT 1 FROM public.email_outbox e WHERE e.deduplication_key='booking_pickup_reminder:'||x.id::text)
   AND NOT EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.entity_type='BOOKING' AND a.entity_id=x.id::text AND a.action='BOOKING_PICKUP_REMINDER_QUEUED')
  ORDER BY x.start_at,x.id LIMIT p_batch_size FOR UPDATE OF x SKIP LOCKED
 LOOP
  n:=clock_timestamp();
  IF booking.status<>'CONFIRMED' OR n>=booking.start_at OR n<booking.start_at-interval '30 minutes'
     OR EXISTS(SELECT 1 FROM public.loans WHERE booking_id=booking.id) THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.entity_type='BOOKING' AND a.entity_id=booking.id::text AND a.action='BOOKING_PICKUP_REMINDER_QUEUED') THEN CONTINUE; END IF;
  INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
  SELECT 'BOOKING_PICKUP_REMINDER',u.email,jsonb_build_object('booking_id',booking.id,'booking_code',booking.booking_code,
    'start_at',booking.start_at,'pickup_window_start_at',booking.pickup_window_start_at,
    'pickup_window_end_at',booking.pickup_window_end_at,'reminded_at',n), 'booking_pickup_reminder:'||booking.id::text
  FROM public.users u WHERE u.id=booking.komting_id
  ON CONFLICT(deduplication_key) DO NOTHING RETURNING id INTO outbox_id;
  IF NOT FOUND THEN CONTINUE; END IF;
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
   after_data,reason,request_id,created_at)
  VALUES(NULL,'SYSTEM','SYSTEM_JOB','BOOKING_PICKUP_REMINDER_QUEUED','BOOKING',booking.id::text,
   jsonb_build_object('outbox_id',outbox_id,'start_at',booking.start_at,'reminded_at',n,'lead_minutes',30),
   'Pengingat pickup satu kali pada30 menit menjelang waktu mulai booking.',p_request_id,n);
  queued:=queued+1;
 END LOOP;
 n:=clock_timestamp();
 SELECT EXISTS(SELECT 1 FROM public.bookings x WHERE x.status='CONFIRMED' AND x.start_at>n
  AND x.start_at-interval '30 minutes'<=n
  AND NOT EXISTS(SELECT 1 FROM public.email_outbox e WHERE e.deduplication_key='booking_pickup_reminder:'||x.id::text)
  AND NOT EXISTS(SELECT 1 FROM public.audit_logs a WHERE a.entity_type='BOOKING' AND a.entity_id=x.id::text AND a.action='BOOKING_PICKUP_REMINDER_QUEUED')) INTO remaining;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
  after_data,reason,request_id,created_at)
 VALUES(NULL,'SYSTEM','SYSTEM_JOB','BOOKING_PICKUP_REMINDER_BATCH_COMPLETED','SYSTEM_JOB',p_request_id,
  jsonb_build_object('queued',queued,'batch_size',p_batch_size,'has_more',remaining,'lead_minutes',30),
  'Eksekusi producer pickup reminder selesai.',p_request_id,n) RETURNING id INTO audit_id;
 RETURN jsonb_build_object('queued',queued,'batch_size',p_batch_size,'has_more',remaining,
  'server_time',n,'job_audit_log_id',audit_id);
END $$;
REVOKE ALL ON FUNCTION public.rpc_enqueue_pickup_reminders(INTEGER,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_enqueue_pickup_reminders(INTEGER,TEXT) TO service_role;
COMMIT;
