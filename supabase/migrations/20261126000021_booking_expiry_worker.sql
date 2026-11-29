-- DRAFT021, local only. Depends on001-020. FR-020: atomic, bounded expiry producer.
-- FR-021 requires historical midnight evidence; missing evidence is reported for ADMIN, never guessed.
BEGIN;
CREATE INDEX idx_bookings_expiry_due ON public.bookings(pickup_window_end_at,id)
 WHERE status='CONFIRMED';

CREATE FUNCTION public.rpc_expire_bookings(p_batch_size INTEGER,p_request_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE b public.bookings%ROWTYPE; n TIMESTAMPTZ; expired INTEGER:=0; remaining BOOLEAN; audit_id UUID;
 reason CONSTANT TEXT:='Batas toleransi pengambilan telah berakhir tanpa pickup.';
BEGIN
 IF p_batch_size IS NULL OR p_batch_size NOT BETWEEN 1 AND 500 OR p_request_id IS NULL
    OR length(p_request_id) NOT BETWEEN 1 AND 200 OR btrim(p_request_id)='' THEN
  RAISE EXCEPTION 'PINJAM_EXPIRY:INVALID_REQUEST';
 END IF;
 -- Booking lock is shared with both pickup paths. SKIP LOCKED avoids waiting behind handovers.
 -- It does not acquire borrower/projector/QR locks, so cannot invert their lock order.
 FOR b IN SELECT x.* FROM public.bookings x
   WHERE x.status='CONFIRMED' AND x.pickup_window_end_at<clock_timestamp()
   ORDER BY x.pickup_window_end_at,x.id LIMIT p_batch_size FOR UPDATE OF x SKIP LOCKED
 LOOP
  n:=clock_timestamp();
  -- CAS even after row selection: never overwrite FULFILLED/CANCELLED/EXPIRED.
  -- A committed loan on an eligible booking violates existing deferred invariants: fail closed.
  IF EXISTS(SELECT 1 FROM public.loans l WHERE l.booking_id=b.id) THEN
   RAISE EXCEPTION 'PINJAM_EXPIRY:TRANSACTION_CONFLICT';
  END IF;
  UPDATE public.bookings SET status='EXPIRED'
   WHERE id=b.id AND status='CONFIRMED' AND pickup_window_end_at<n;
  IF NOT FOUND THEN CONTINUE; END IF;
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
    before_data,after_data,reason,request_id,created_at)
  VALUES(NULL,'SYSTEM','SYSTEM_JOB','BOOKING_EXPIRED','BOOKING',b.id::text,
    jsonb_build_object('status','CONFIRMED','pickup_window_end_at',b.pickup_window_end_at),
    jsonb_build_object('status','EXPIRED','expired_at',n),reason,p_request_id,n);
  INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
  SELECT 'BOOKING_EXPIRED',u.email,jsonb_build_object('booking_code',b.booking_code,
    'expired_at',n,'reason',reason,'pickup_window_end_at',b.pickup_window_end_at),
    'booking_expired:'||b.id::text FROM public.users u WHERE u.id=b.komting_id;
  -- Do NOT revoke QR: same-day ADMIN late pickup must retain the original, non-revoked token.
  -- Do NOT touch projector, loan, assignment, cancellation fields or lifecycle_seq.
  expired:=expired+1;
 END LOOP;
 n:=clock_timestamp();
 SELECT EXISTS(SELECT 1 FROM public.bookings x WHERE x.status='CONFIRMED' AND x.pickup_window_end_at<n) INTO remaining;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
   after_data,reason,request_id,created_at)
 VALUES(NULL,'SYSTEM','SYSTEM_JOB','BOOKING_EXPIRY_BATCH_COMPLETED','SYSTEM_JOB',p_request_id,
   jsonb_build_object('expired',expired,'batch_size',p_batch_size,'has_more',remaining),
   'Eksekusi worker expiry booking selesai.',p_request_id,n) RETURNING id INTO audit_id;
 RETURN jsonb_build_object('expired',expired,'batch_size',p_batch_size,'has_more',remaining,
   'server_time',n,'job_audit_log_id',audit_id);
END $$;
REVOKE ALL ON FUNCTION public.rpc_expire_bookings(INTEGER,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_expire_bookings(INTEGER,TEXT) TO service_role;

-- Evidence starts at installation/INSERT. Never backfill an observation with a past timestamp.
CREATE TABLE public.projector_physical_observations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 observation_seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
 projector_id UUID NOT NULL REFERENCES public.projectors(id),
 physical_status TEXT NOT NULL CHECK(physical_status IN ('AVAILABLE','BORROWED','MAINTENANCE','INACTIVE')),
 observed_at TIMESTAMPTZ NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('BASELINE','INSERT','UPDATE'))
);
CREATE INDEX idx_projector_physical_observations_asof ON public.projector_physical_observations(projector_id,observed_at DESC,observation_seq DESC);
ALTER TABLE public.projector_physical_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.projector_physical_observations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.projector_physical_observations TO service_role;
REVOKE ALL ON SEQUENCE public.projector_physical_observations_observation_seq_seq FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER observations_no_edit BEFORE UPDATE OR DELETE ON public.projector_physical_observations
 FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();
CREATE TRIGGER observations_no_truncate BEFORE TRUNCATE ON public.projector_physical_observations
 FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_audit_log_mutation();
CREATE FUNCTION public.record_projector_physical_observation() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF TG_OP='INSERT' OR NEW.physical_status IS DISTINCT FROM OLD.physical_status THEN
  INSERT INTO public.projector_physical_observations(projector_id,physical_status,observed_at,source)
  VALUES(NEW.id,NEW.physical_status,clock_timestamp(),TG_OP);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.record_projector_physical_observation() FROM PUBLIC,anon,authenticated,service_role;
-- CREATE TRIGGER obtains a table lock that blocks concurrent INSERT/UPDATE until baseline+commit.
CREATE TRIGGER record_projector_physical_observation AFTER INSERT OR UPDATE ON public.projectors
 FOR EACH ROW EXECUTE FUNCTION public.record_projector_physical_observation();
INSERT INTO public.projector_physical_observations(projector_id,physical_status,observed_at,source)
 SELECT id,physical_status,clock_timestamp(),'BASELINE' FROM public.projectors;

CREATE TABLE public.booking_midnight_checks (
 booking_id UUID PRIMARY KEY REFERENCES public.bookings(id),
 boundary_at TIMESTAMPTZ NOT NULL,
 checked_at TIMESTAMPTZ NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('AVAILABLE','CANCELLED','NEEDS_ADMIN')),
 observation_id UUID REFERENCES public.projector_physical_observations(id),
 request_id TEXT NOT NULL CHECK(length(request_id) BETWEEN 1 AND 200 AND btrim(request_id)<>''),
 CHECK(checked_at>=boundary_at),
 CHECK((outcome='NEEDS_ADMIN' AND observation_id IS NULL) OR (outcome<>'NEEDS_ADMIN' AND observation_id IS NOT NULL))
);
ALTER TABLE public.booking_midnight_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.booking_midnight_checks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.booking_midnight_checks TO service_role;
CREATE TRIGGER midnight_checks_no_edit BEFORE UPDATE OR DELETE ON public.booking_midnight_checks
 FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();
CREATE TRIGGER midnight_checks_no_truncate BEFORE TRUNCATE ON public.booking_midnight_checks
 FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE FUNCTION public.rpc_check_midnight_bookings(p_batch_size INTEGER,p_request_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE b public.bookings%ROWTYPE; o public.projector_physical_observations%ROWTYPE;
 boundary TIMESTAMPTZ; n TIMESTAMPTZ; cancelled INTEGER:=0; available INTEGER:=0; manual INTEGER:=0;
 result TEXT; reason TEXT; audit_id UUID; remaining BOOLEAN;
BEGIN
 IF p_batch_size IS NULL OR p_batch_size NOT BETWEEN 1 AND 500 OR p_request_id IS NULL
    OR length(p_request_id) NOT BETWEEN 1 AND 200 OR btrim(p_request_id)='' THEN RAISE EXCEPTION 'PINJAM_EXPIRY:INVALID_REQUEST'; END IF;
 -- Only overnight reservations: a same-day booking must not be retroactively checked at a boundary before its creation.
 FOR b IN SELECT x.* FROM public.bookings x
  WHERE x.status='CONFIRMED' AND x.booking_date<=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
   AND x.created_at<(x.booking_date::timestamp AT TIME ZONE 'Asia/Jakarta')
   AND NOT EXISTS(SELECT 1 FROM public.booking_midnight_checks c WHERE c.booking_id=x.id)
  ORDER BY x.booking_date,x.id LIMIT p_batch_size FOR UPDATE OF x SKIP LOCKED
 LOOP
  -- The cursor snapshot can predate another worker's checkpoint commit without a booking UPDATE.
  -- Recheck in a fresh READ COMMITTED statement after acquiring the booking lock.
  IF EXISTS(SELECT 1 FROM public.booking_midnight_checks WHERE booking_id=b.id) THEN CONTINUE; END IF;
  -- Same booking->projector order as handovers; synchronize history with committed physical changes.
  PERFORM 1 FROM public.projectors WHERE id=b.projector_id FOR UPDATE;
  n:=clock_timestamp();boundary:=b.booking_date::timestamp AT TIME ZONE 'Asia/Jakarta';
  SELECT * INTO o FROM public.projector_physical_observations
   WHERE projector_id=b.projector_id AND observed_at<=boundary
   ORDER BY observed_at DESC,observation_seq DESC LIMIT 1;
  IF NOT FOUND THEN
   result:='NEEDS_ADMIN';manual:=manual+1;
   reason:='Tidak tersedia bukti kondisi fisik unit pada pukul 00.00 Asia/Jakarta; perlu pemeriksaan ADMIN.';
  ELSIF o.physical_status='AVAILABLE' THEN
   result:='AVAILABLE';available:=available+1;
   reason:='Riwayat kondisi fisik membuktikan unit AVAILABLE pada pergantian tanggal booking.';
  ELSE
   result:='CANCELLED';cancelled:=cancelled+1;
   reason:='Unit belum AVAILABLE pada pukul 00.00 Asia/Jakarta saat tanggal booking dimulai.';
   UPDATE public.bookings SET status='CANCELLED',cancelled_at=n,cancelled_by=NULL,cancel_reason=reason
    WHERE id=b.id AND status='CONFIRMED';
   IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_EXPIRY:TRANSACTION_CONFLICT'; END IF;
   UPDATE public.qr_tokens SET revoked_at=n WHERE booking_id=b.id AND revoked_at IS NULL;
   INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
   SELECT 'BOOKING_CANCELLED',u.email,jsonb_build_object('booking_code',b.booking_code,'cancelled_at',n,
     'cancel_reason',reason,'boundary_at',boundary,'source','MIDNIGHT_AVAILABILITY'),
     'booking_cancelled:'||b.id::text FROM public.users u WHERE u.id=b.komting_id;
  END IF;
  INSERT INTO public.booking_midnight_checks(booking_id,boundary_at,checked_at,outcome,observation_id,request_id)
   VALUES(b.id,boundary,n,result,o.id,p_request_id);
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,
   before_data,after_data,reason,request_id,created_at)
  VALUES(NULL,'SYSTEM','SYSTEM_JOB',CASE WHEN result='CANCELLED' THEN 'BOOKING_CANCELLED'
    WHEN result='NEEDS_ADMIN' THEN 'BOOKING_MIDNIGHT_REVIEW_REQUIRED' ELSE 'BOOKING_MIDNIGHT_AVAILABLE' END,
   'BOOKING',b.id::text,jsonb_build_object('status','CONFIRMED'),
   jsonb_build_object('status',CASE WHEN result='CANCELLED' THEN 'CANCELLED' ELSE 'CONFIRMED' END,
     'outcome',result,'boundary_at',boundary,'observation_id',o.id,'physical_status_at_midnight',o.physical_status),
   reason,p_request_id,n);
 END LOOP;
 SELECT EXISTS(SELECT 1 FROM public.bookings x WHERE x.status='CONFIRMED'
   AND x.booking_date<=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
   AND x.created_at<(x.booking_date::timestamp AT TIME ZONE 'Asia/Jakarta')
   AND NOT EXISTS(SELECT 1 FROM public.booking_midnight_checks c WHERE c.booking_id=x.id)) INTO remaining;
 n:=clock_timestamp();
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,after_data,reason,request_id,created_at)
 VALUES(NULL,'SYSTEM','SYSTEM_JOB','BOOKING_MIDNIGHT_BATCH_COMPLETED','SYSTEM_JOB',p_request_id,
  jsonb_build_object('cancelled',cancelled,'checked_available',available,'needs_admin',manual,'has_more',remaining),
  'Eksekusi pemeriksaan booking lintas hari selesai.',p_request_id,n) RETURNING id INTO audit_id;
 RETURN jsonb_build_object('cancelled',cancelled,'checked_available',available,'needs_admin',manual,
  'batch_size',p_batch_size,'has_more',remaining,'server_time',n,'job_audit_log_id',audit_id);
END $$;
REVOKE ALL ON FUNCTION public.rpc_check_midnight_bookings(INTEGER,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_check_midnight_bookings(INTEGER,TEXT) TO service_role;
COMMIT;
