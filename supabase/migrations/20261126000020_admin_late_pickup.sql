-- DRAFT020. Local only. Depends on001-019; no historical migration edits.
BEGIN;
CREATE TABLE public.late_pickup_authorizations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id UUID NOT NULL UNIQUE REFERENCES public.bookings(id),
 qr_token_id UUID NOT NULL UNIQUE REFERENCES public.qr_tokens(id),
 loan_id UUID NOT NULL UNIQUE REFERENCES public.loans(id) DEFERRABLE INITIALLY DEFERRED,
 authorized_by UUID NOT NULL REFERENCES public.users(id),
 reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 authorized_at TIMESTAMPTZ NOT NULL,
 consumed_at TIMESTAMPTZ NOT NULL CHECK(consumed_at=authorized_at),
 issuing_transaction_xid BIGINT NOT NULL,
 request_id TEXT NOT NULL CHECK(length(request_id) BETWEEN 1 AND 200)
);
ALTER TABLE public.late_pickup_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.late_pickup_authorizations FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.late_pickup_authorizations TO service_role;
CREATE TRIGGER late_pickup_history_immutable BEFORE UPDATE OR DELETE ON public.late_pickup_authorizations
 FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();
CREATE TRIGGER late_pickup_history_no_truncate BEFORE TRUNCATE ON public.late_pickup_authorizations
 FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Internal read-only eligibility. Never trusts a caller-provided time/eligibility flag.
CREATE FUNCTION public.late_pickup_state(p_booking_id UUID,p_qr_hash TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE b public.bookings%ROWTYPE; q public.qr_tokens%ROWTYPE; p public.projectors%ROWTYPE;
 u public.users%ROWTYPE; n TIMESTAMPTZ:=clock_timestamp(); deadline TIMESTAMPTZ; closes TEXT;
BEGIN
 SELECT * INTO b FROM public.bookings WHERE id=p_booking_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_LATE:BOOKING_NOT_FOUND'; END IF;
 IF b.booking_date IS DISTINCT FROM (n AT TIME ZONE 'Asia/Jakarta')::date
    OR b.status NOT IN ('CONFIRMED','EXPIRED') OR b.cancelled_at IS NOT NULL
    OR b.cancelled_by IS NOT NULL OR b.cancel_reason IS NOT NULL
    OR b.pickup_window_start_at IS NULL OR b.pickup_window_end_at IS NULL
    OR n<b.pickup_window_start_at OR n<=b.pickup_window_end_at THEN
  RAISE EXCEPTION 'PINJAM_LATE:LATE_PICKUP_NOT_ELIGIBLE';
 END IF;
 closes:=b.operating_hours_snapshot->>'closes_at';
 IF closes IS NULL OR closes !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
    OR b.estimated_return_at IS NULL THEN RAISE EXCEPTION 'PINJAM_LATE:LATE_PICKUP_NOT_ELIGIBLE'; END IF;
 deadline:=LEAST(b.estimated_return_at,(b.booking_date+closes::time) AT TIME ZONE 'Asia/Jakarta',
                 (b.booking_date+1)::timestamp AT TIME ZONE 'Asia/Jakarta');
 IF n>=deadline THEN RAISE EXCEPTION 'PINJAM_LATE:LATE_PICKUP_WINDOW_CLOSED'; END IF;
 SELECT * INTO u FROM public.users WHERE id=b.komting_id;
 IF NOT FOUND OR u.role<>'KOMTING' OR u.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_LATE:ACCOUNT_NOT_ACTIVE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.komting_assignments WHERE user_id=u.id AND status='ACTIVE') THEN RAISE EXCEPTION 'PINJAM_LATE:KOMTING_ASSIGNMENT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM public.loans WHERE booking_id=b.id) THEN RAISE EXCEPTION 'PINJAM_LATE:QR_ACTION_MISMATCH'; END IF;
 IF EXISTS(SELECT 1 FROM public.loans WHERE komting_id=u.id AND status='ACTIVE') THEN RAISE EXCEPTION 'PINJAM_LATE:ACTIVE_LOAN_EXISTS'; END IF;
 IF EXISTS(SELECT 1 FROM public.bookings WHERE komting_id=u.id AND status='CONFIRMED' AND id<>b.id) THEN RAISE EXCEPTION 'PINJAM_LATE:ACTIVE_BOOKING_EXISTS'; END IF;
 SELECT * INTO p FROM public.projectors WHERE id=b.projector_id;
 IF NOT FOUND OR NOT p.is_active OR p.physical_status<>'AVAILABLE'
    OR EXISTS(SELECT 1 FROM public.loans WHERE projector_id=p.id AND status='ACTIVE')
    OR EXISTS(SELECT 1 FROM public.maintenance_records WHERE projector_id=p.id AND status='IN_PROGRESS') THEN RAISE EXCEPTION 'PINJAM_LATE:PROJECTOR_NOT_AVAILABLE'; END IF;
 IF EXISTS(SELECT 1 FROM public.bookings x WHERE x.id<>b.id AND x.projector_id=p.id AND x.status='CONFIRMED'
           AND tstzrange(x.start_at,x.estimated_return_at,'[)') && tstzrange(n,b.estimated_return_at,'[)')) THEN RAISE EXCEPTION 'PINJAM_LATE:BOOKING_CONFLICT'; END IF;
 SELECT * INTO q FROM public.qr_tokens WHERE booking_id=b.id;
 IF NOT FOUND OR p_qr_hash IS NULL OR p_qr_hash !~ '^[a-f0-9]{64}$' OR q.token_hash IS DISTINCT FROM p_qr_hash OR q.scope<>'PICKUP_AND_RETURN' THEN RAISE EXCEPTION 'PINJAM_LATE:QR_INVALID'; END IF;
 IF q.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'PINJAM_LATE:QR_EXPIRED'; END IF;
 IF q.pickup_used_at IS NOT NULL OR q.return_used_at IS NOT NULL OR q.loan_id IS NOT NULL THEN RAISE EXCEPTION 'PINJAM_LATE:QR_ACTION_MISMATCH'; END IF;
 RETURN jsonb_build_object('eligible',true,'reasons','[]'::jsonb,'booking_id',b.id,'deadline_at',deadline,'server_time',n,'requires_confirmation',true);
END $$;
REVOKE ALL ON FUNCTION public.late_pickup_state(UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.rpc_admin_late_pickup_preview(p_booking_id UUID,p_actor UUID,p_qr_hash TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; code TEXT;
BEGIN
 SELECT * INTO u FROM public.users WHERE id=p_actor;
 IF NOT FOUND OR u.role<>'ADMIN' THEN RAISE EXCEPTION 'PINJAM_LATE:FORBIDDEN'; END IF;
 IF u.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_LATE:ACCOUNT_NOT_ACTIVE'; END IF;
 BEGIN RETURN public.late_pickup_state(p_booking_id,p_qr_hash);
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'PINJAM_LATE:%' OR SQLERRM='PINJAM_LATE:BOOKING_NOT_FOUND' THEN RAISE; END IF;
  code:=split_part(SQLERRM,':',2);
  RETURN jsonb_build_object('eligible',false,'reasons',jsonb_build_array(code),'booking_id',p_booking_id,'server_time',clock_timestamp(),'requires_confirmation',true);
 END;
END $$;

CREATE FUNCTION public.rpc_komting_late_qr_presentation(p_booking_id UUID,p_actor UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h TEXT;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bookings b JOIN public.users u ON u.id=b.komting_id
    WHERE b.id=p_booking_id AND u.id=p_actor AND u.role='KOMTING' AND u.account_status='ACTIVE') THEN RAISE EXCEPTION 'PINJAM_LATE:FORBIDDEN'; END IF;
 SELECT token_hash INTO h FROM public.qr_tokens WHERE booking_id=p_booking_id;
 BEGIN PERFORM public.late_pickup_state(p_booking_id,h); RETURN true;
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'PINJAM_LATE:%' THEN RAISE; END IF; RETURN false; END;
END $$;

CREATE FUNCTION public.rpc_admin_late_pickup(
 p_booking_id UUID,p_actor UUID,p_qr_hash TEXT,p_reason TEXT,p_confirmed BOOLEAN,
 p_received_by TEXT,p_representative_name TEXT,p_note TEXT,p_key TEXT,p_request_id TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE b public.bookings%ROWTYPE; a public.users%ROWTYPE; k UUID; q public.qr_tokens%ROWTYPE;
 loan public.loans%ROWTYPE; auth_id UUID:=gen_random_uuid(); loan_id UUID:=gen_random_uuid();
 n TIMESTAMPTZ; state JSONB; r public.idempotency_records%ROWTYPE; scope TEXT; hash TEXT; payload JSONB;
 reason TEXT:=public.correction_trim(p_reason); rep TEXT:=NULLIF(public.correction_trim(p_representative_name),'');
 note TEXT:=NULLIF(public.correction_trim(p_note),''); result JSONB; audit_auth UUID; audit_loan UUID;
BEGIN
 SELECT * INTO a FROM public.users WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR a.role<>'ADMIN' THEN RAISE EXCEPTION 'PINJAM_LATE:FORBIDDEN'; END IF;
 IF a.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_LATE:ACCOUNT_NOT_ACTIVE'; END IF;
 IF p_booking_id IS NULL OR p_confirmed IS DISTINCT FROM true OR reason IS NULL OR length(reason) NOT BETWEEN 10 AND 1000
    OR p_received_by IS NULL OR p_received_by NOT IN ('KOMTING','REPRESENTATIVE')
    OR (p_received_by='REPRESENTATIVE' AND (rep IS NULL OR length(rep)>255))
    OR (p_received_by='KOMTING' AND rep IS NOT NULL) OR length(note)>2000
    OR p_qr_hash IS NULL OR p_qr_hash !~ '^[a-f0-9]{64}$'
    OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{8,128}$' OR p_request_id IS NULL OR length(btrim(p_request_id)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'PINJAM_LATE:INVALID_REQUEST'; END IF;
 scope:='POST /api/v1/admin/bookings/'||p_booking_id::text||'/late-pickup';
 payload:=jsonb_build_object('qr_hash',p_qr_hash,'reason',reason,'confirmed',true,'received_by',p_received_by,'representative_name',rep,'note',note);
 hash:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||scope||':'||p_key,20));
 SELECT * INTO r FROM public.idempotency_records WHERE actor_user_id=p_actor AND route_or_operation=scope AND idempotency_key=p_key FOR UPDATE;
 IF FOUND THEN
  IF r.request_hash IS DISTINCT FROM hash THEN RAISE EXCEPTION 'PINJAM_LATE:IDEMPOTENCY_KEY_REUSED'; END IF;
  IF r.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'PINJAM_LATE:IDEMPOTENCY_KEY_EXPIRED'; END IF;
  IF r.status<>'COMPLETED' OR r.response_status IS DISTINCT FROM 200 OR r.response_body IS NULL THEN RAISE EXCEPTION 'PINJAM_LATE:TRANSACTION_CONFLICT'; END IF;
  RETURN r.response_body;
 END IF;
 -- Serialize borrower operations without blocking foreign-key KEY SHARE in cancellation/return.
 -- NO KEY UPDATE still conflicts with borrower status updates and other borrower operations.
 -- Read immutable borrower ID first; take borrower/assignment locks before booking.
 SELECT komting_id INTO k FROM public.bookings WHERE id=p_booking_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_LATE:BOOKING_NOT_FOUND'; END IF;
 PERFORM 1 FROM public.users WHERE id=k FOR NO KEY UPDATE;
 PERFORM 1 FROM public.komting_assignments WHERE user_id=k AND status='ACTIVE' FOR SHARE;
 SELECT * INTO b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
 IF b.komting_id IS DISTINCT FROM k THEN RAISE EXCEPTION 'PINJAM_LATE:TRANSACTION_CONFLICT'; END IF;
 PERFORM 1 FROM public.projectors WHERE id=b.projector_id FOR UPDATE;
 SELECT * INTO q FROM public.qr_tokens WHERE booking_id=b.id FOR UPDATE;
 state:=public.late_pickup_state(b.id,p_qr_hash); -- Wall-clock after all waits, all rules repeated.
 n:=clock_timestamp();
 IF n>=(state->>'deadline_at')::timestamptz THEN RAISE EXCEPTION 'PINJAM_LATE:LATE_PICKUP_WINDOW_CLOSED'; END IF;
 INSERT INTO public.late_pickup_authorizations(id,booking_id,qr_token_id,loan_id,authorized_by,reason,authorized_at,consumed_at,issuing_transaction_xid,request_id)
 VALUES(auth_id,b.id,q.id,loan_id,p_actor,reason,n,n,txid_current(),p_request_id);
 UPDATE public.bookings SET status='FULFILLED' WHERE id=b.id;
 UPDATE public.projectors SET physical_status='BORROWED' WHERE id=b.projector_id;
 INSERT INTO public.loans(id,booking_id,projector_id,komting_id,status,picked_up_at,pickup_processed_by,pickup_received_by,representative_name)
 VALUES(loan_id,b.id,b.projector_id,b.komting_id,'ACTIVE',n,p_actor,p_received_by,rep) RETURNING * INTO loan;
 UPDATE public.qr_tokens SET pickup_used_at=n,loan_id=loan.id WHERE id=q.id;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,reason,request_id,created_at)
 VALUES(p_actor,'ADMIN','API','LATE_PICKUP_AUTHORIZED','BOOKING',b.id::text,
 jsonb_build_object('status',b.status,'pickup_window_end_at',b.pickup_window_end_at),
 jsonb_build_object('status','FULFILLED','authorization_id',auth_id,'loan_id',loan.id,'mode','IMMEDIATE_SINGLE_USE'),reason,p_request_id,n) RETURNING id INTO audit_auth;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,after_data,reason,request_id,created_at)
 VALUES(p_actor,'ADMIN','API','LOAN_PICKUP_CONFIRMED','LOAN',loan.id::text,
 jsonb_build_object('booking_id',b.id,'loan_id',loan.id,'projector_id',b.projector_id,'received_by',p_received_by,'representative_name',rep,'note',note,'picked_up_at',n,'authorization_id',auth_id),reason,p_request_id,n) RETURNING id INTO audit_loan;
 INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
 SELECT 'LOAN_STARTED',u.email,jsonb_build_object('subject','Peminjaman Proyektor Aktif — '||b.booking_code,'loan_id',loan.id,'booking_code',b.booking_code,'projector_name',p.name,'picked_up_at',n),'loan_started:'||loan.id::text
 FROM public.users u CROSS JOIN public.projectors p WHERE u.id=b.komting_id AND p.id=b.projector_id;
 result:=jsonb_build_object('booking',jsonb_build_object('id',b.id,'status','FULFILLED'),
 'loan',jsonb_build_object('id',loan.id,'status','ACTIVE','picked_up_at',n),
 'projector',jsonb_build_object('id',b.projector_id,'physical_status','BORROWED'),
 'authorization',jsonb_build_object('id',auth_id,'mode','IMMEDIATE_SINGLE_USE','authorized_at',n,'consumed_at',n),
 'audit_log_ids',jsonb_build_array(audit_auth,audit_loan));
 INSERT INTO public.idempotency_records(idempotency_key,actor_user_id,route_or_operation,request_hash,response_status,response_body,expires_at)
 VALUES(p_key,p_actor,scope,hash,200,result,clock_timestamp()+interval '24 hours');
 RETURN result;
END $$;

-- Deferred identity proof: a committed authorization is always consumed and fully bound.
CREATE FUNCTION public.verify_late_pickup_authorization() RETURNS TRIGGER LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.issuing_transaction_xid<>txid_current() OR NOT EXISTS(
  SELECT 1 FROM public.bookings b JOIN public.loans l ON l.booking_id=b.id
   JOIN public.qr_tokens q ON q.booking_id=b.id JOIN public.users u ON u.id=NEW.authorized_by
  WHERE b.id=NEW.booking_id AND b.status='FULFILLED' AND l.id=NEW.loan_id AND l.pickup_processed_by=u.id
   AND l.picked_up_at=NEW.consumed_at AND q.id=NEW.qr_token_id AND q.loan_id=l.id
   AND q.pickup_used_at=NEW.consumed_at AND u.role='ADMIN' AND u.account_status='ACTIVE') THEN
  RAISE EXCEPTION 'PINJAM_LATE:TRANSACTION_CONFLICT';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.verify_late_pickup_authorization() FROM PUBLIC,anon,authenticated,service_role;
CREATE CONSTRAINT TRIGGER verify_late_pickup_authorization AFTER INSERT ON public.late_pickup_authorizations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_late_pickup_authorization();

REVOKE ALL ON FUNCTION public.rpc_admin_late_pickup_preview(UUID,UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.rpc_komting_late_qr_presentation(UUID,UUID) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.rpc_admin_late_pickup(UUID,UUID,TEXT,TEXT,BOOLEAN,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_late_pickup_preview(UUID,UUID,TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_komting_late_qr_presentation(UUID,UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_late_pickup(UUID,UUID,TEXT,TEXT,BOOLEAN,TEXT,TEXT,TEXT,TEXT,TEXT) TO service_role;

-- Existing immutability/revocation/anti-replay guards retained; only scoped consumption changes.
CREATE OR REPLACE FUNCTION public.guard_qr_token_lifecycle()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_clock TIMESTAMPTZ := pg_catalog.clock_timestamp();
BEGIN
  IF OLD.booking_id IS DISTINCT FROM NEW.booking_id THEN
    RAISE EXCEPTION 'qr_tokens.booking_id is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.token_hash IS DISTINCT FROM NEW.token_hash THEN
    RAISE EXCEPTION 'qr_tokens.token_hash is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.scope IS DISTINCT FROM NEW.scope THEN
    RAISE EXCEPTION 'qr_tokens.scope is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'qr_tokens.created_at is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.return_used_at IS NOT NULL AND (
    NEW.return_used_at IS DISTINCT FROM OLD.return_used_at
    OR NEW.pickup_used_at IS DISTINCT FROM OLD.pickup_used_at
    OR NEW.loan_id IS DISTINCT FROM OLD.loan_id
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
  ) THEN
    RAISE EXCEPTION 'completed qr_token cannot be modified'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.loan_id IS NOT NULL AND NEW.loan_id IS DISTINCT FROM OLD.loan_id THEN
    RAISE EXCEPTION 'qr_tokens.loan_id cannot be reassigned or cleared once linked'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'revoked qr_token cannot be reactivated or modified'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.pickup_used_at IS NOT NULL AND NEW.pickup_used_at IS DISTINCT FROM OLD.pickup_used_at THEN
    RAISE EXCEPTION 'qr_tokens.pickup_used_at cannot be modified or cleared (anti-replay)'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'cannot modify expires_at of a revoked qr_token'
        USING ERRCODE = '23514';
    END IF;

    IF OLD.expires_at < v_clock THEN
      RAISE EXCEPTION 'cannot modify expires_at after qr_token has already expired'
        USING ERRCODE = '23514';
    END IF;

    IF OLD.pickup_used_at IS NOT NULL AND NEW.expires_at < OLD.pickup_used_at THEN
      RAISE EXCEPTION 'cannot shorten qr_tokens.expires_at before pickup_used_at'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
    IF (OLD.pickup_used_at IS NULL AND NEW.pickup_used_at IS NOT NULL)
       OR (OLD.return_used_at IS NULL AND NEW.return_used_at IS NOT NULL)
       OR (OLD.loan_id IS NULL AND NEW.loan_id IS NOT NULL) THEN
      RAISE EXCEPTION 'revoked qr_token cannot be consumed or linked to a loan'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF OLD.pickup_used_at IS NULL AND NEW.pickup_used_at IS NOT NULL THEN
    IF NEW.scope NOT IN ('PICKUP','PICKUP_AND_RETURN') THEN RAISE EXCEPTION 'QR scope does not allow pickup' USING ERRCODE='23514'; END IF;
    IF NEW.pickup_used_at < OLD.created_at THEN
      RAISE EXCEPTION 'qr_tokens.pickup_used_at cannot precede created_at'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.pickup_used_at > NEW.expires_at OR v_clock > NEW.expires_at THEN
      IF NOT EXISTS (SELECT 1 FROM public.late_pickup_authorizations a
          JOIN public.loans l ON l.id=a.loan_id JOIN public.bookings b ON b.id=a.booking_id
          JOIN public.users u ON u.id=a.authorized_by
          WHERE a.booking_id=NEW.booking_id AND a.qr_token_id=NEW.id AND a.loan_id=NEW.loan_id
           AND a.issuing_transaction_xid=pg_catalog.txid_current() AND a.consumed_at=NEW.pickup_used_at
           AND l.pickup_processed_by=a.authorized_by AND l.picked_up_at=a.consumed_at AND l.status='ACTIVE'
           AND u.role='ADMIN' AND u.account_status='ACTIVE'
           AND b.status='FULFILLED' AND (v_clock AT TIME ZONE 'Asia/Jakarta')::date=b.booking_date
           AND v_clock<b.estimated_return_at
           AND v_clock<(b.booking_date+(b.operating_hours_snapshot->>'closes_at')::time) AT TIME ZONE 'Asia/Jakarta') THEN
        RAISE EXCEPTION 'expired qr_token cannot be consumed for pickup' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;

  IF OLD.return_used_at IS NULL AND NEW.return_used_at IS NOT NULL THEN
    IF NEW.return_used_at < OLD.created_at THEN
      RAISE EXCEPTION 'qr_tokens.return_used_at cannot precede created_at'
        USING ERRCODE = '23514';
    END IF;
    -- Return expiry is evaluated by binding and actual handover, not the pickup window.
    IF NEW.loan_id IS NULL OR NEW.pickup_used_at IS NULL OR NEW.scope NOT IN ('RETURN','PICKUP_AND_RETURN')
       OR NOT EXISTS(SELECT 1 FROM public.loans l JOIN public.return_inspections i ON i.loan_id=l.id
         WHERE l.id=NEW.loan_id AND l.booking_id=NEW.booking_id AND l.status='RETURNED'
          AND l.returned_at=NEW.return_used_at AND i.inspected_at=NEW.return_used_at) THEN
      RAISE EXCEPTION 'QR return requires completed bound loan and inspection' USING ERRCODE='23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Preserve original return/inspection/fine/outbox behavior; validate binding, allow elapsed pickup expiry.
CREATE OR REPLACE FUNCTION public.rpc_staff_confirm_return(
  p_loan_id UUID,
  p_staff_user_id UUID,
  p_qr_payload_hash TEXT,
  p_returned_by TEXT,
  p_representative_name TEXT DEFAULT NULL,
  p_projector_condition TEXT DEFAULT 'NORMAL',
  p_accessories_condition TEXT DEFAULT 'COMPLETE',
  p_unit_disposition TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_evidence_photo_storage_key TEXT DEFAULT NULL,
  p_fine_amount NUMERIC DEFAULT 0.00,
  p_fine_notes TEXT DEFAULT NULL,
  p_request_id TEXT DEFAULT 'req_internal'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff public.users%ROWTYPE;
  v_komting_user public.users%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_proj public.projectors%ROWTYPE;
  v_qr public.qr_tokens%ROWTYPE;
  v_inspection public.return_inspections%ROWTYPE;
  v_fine public.loan_fines%ROWTYPE;
  v_now TIMESTAMPTZ;
  v_clean_qr_hash TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_qr_payload_hash, '')), '');
  v_clean_rep_name TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_representative_name, '')), '');
  v_clean_note TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
  v_clean_evidence_key TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_evidence_photo_storage_key, '')), '');
  v_clean_fine_notes TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_fine_notes, '')), '');
  v_target_disposition TEXT;
  v_is_overdue BOOLEAN := FALSE;
  v_calc_overdue_minutes INTEGER := 0;
  v_fine_type TEXT := 'NONE';
  v_clean_disposition TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_unit_disposition, '')), '');
BEGIN
  -- 1. Basic Parameter Validation
  IF p_loan_id IS NULL OR p_staff_user_id IS NULL OR p_returned_by IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  -- QR payload hash is strictly required
  IF v_clean_qr_hash IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_PAYLOAD_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  IF p_returned_by NOT IN ('KOMTING', 'REPRESENTATIVE') THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  IF p_returned_by = 'REPRESENTATIVE' AND v_clean_rep_name IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:REPRESENTATIVE_NAME_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  IF p_projector_condition NOT IN ('NORMAL', 'DAMAGED') THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  IF p_accessories_condition NOT IN ('COMPLETE', 'INCOMPLETE') THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  -- 2. Projector Disposition Resolution
  IF v_clean_disposition IS NULL THEN
    IF p_projector_condition = 'DAMAGED' OR p_accessories_condition = 'INCOMPLETE' THEN
      v_target_disposition := 'MAINTENANCE';
    ELSE
      v_target_disposition := 'AVAILABLE';
    END IF;
  ELSE
    v_target_disposition := v_clean_disposition;
  END IF;

  IF v_target_disposition NOT IN ('AVAILABLE', 'MAINTENANCE') THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  -- Business Rule: Damaged or incomplete unit CANNOT be set as AVAILABLE
  IF (p_projector_condition = 'DAMAGED' OR p_accessories_condition = 'INCOMPLETE') AND v_target_disposition = 'AVAILABLE' THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_DISPOSITION_FOR_DAMAGED_UNIT' USING ERRCODE = 'P0001';
  END IF;

  -- Evidence photo requirement check
  IF (p_projector_condition = 'DAMAGED' OR p_accessories_condition = 'INCOMPLETE') AND v_clean_evidence_key IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:EVIDENCE_PHOTO_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  -- 3. Validate Staff Actor
  SELECT * INTO v_staff
  FROM public.users u
  WHERE u.id = p_staff_user_id FOR SHARE;

  IF NOT FOUND OR v_staff.role NOT IN ('STAFF', 'ADMIN') OR v_staff.account_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;

  -- 4. Lock Loan
  SELECT * INTO v_loan
  FROM public.loans l
  WHERE l.id = p_loan_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:LOAN_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_loan.status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'PINJAM_ERR:LOAN_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;

  -- 5. Lock Related Booking & Projector
  SELECT * INTO v_booking
  FROM public.bookings b
  WHERE b.id = v_loan.booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:BOOKING_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_proj
  FROM public.projectors p
  WHERE p.id = v_loan.projector_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 6. Lock and Validate Return QR Token
  SELECT * INTO v_qr
  FROM public.qr_tokens qt
  WHERE qt.booking_id = v_booking.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  v_now := pg_catalog.clock_timestamp(); -- after row locks

  -- Defensive against NULL or hash mismatch
  IF v_qr.token_hash IS NULL OR v_qr.token_hash <> v_clean_qr_hash THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_PAYLOAD_MISMATCH' USING ERRCODE = 'P0001';
  END IF;

  -- Defensive against revoked or expired QR token (consistent with BE-4)
  IF v_qr.revoked_at IS NOT NULL OR v_qr.expires_at IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_EXPIRED' USING ERRCODE = 'P0001';
  END IF;

  -- Defensive against NULL or invalid action scope
  IF v_qr.scope IS NULL OR v_qr.scope NOT IN ('RETURN', 'PICKUP_AND_RETURN') THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_ACTION_MISMATCH' USING ERRCODE = 'P0001';
  END IF;

  IF v_qr.pickup_used_at IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_NOT_USED_FOR_PICKUP' USING ERRCODE = 'P0001';
  END IF;

  IF v_qr.return_used_at IS NOT NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_ALREADY_USED' USING ERRCODE = 'P0001';
  END IF;

  IF v_qr.loan_id IS DISTINCT FROM v_loan.id THEN RAISE EXCEPTION 'PINJAM_ERR:QR_ACTION_MISMATCH'; END IF;

  -- 7. Invariant: One inspection and one fine per loan
  IF EXISTS (SELECT 1 FROM public.return_inspections ri WHERE ri.loan_id = v_loan.id) THEN
    RAISE EXCEPTION 'PINJAM_ERR:INSPECTION_ALREADY_EXISTS' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM public.loan_fines lf WHERE lf.loan_id = v_loan.id) THEN
    RAISE EXCEPTION 'PINJAM_ERR:FINE_ALREADY_EXISTS' USING ERRCODE = 'P0001';
  END IF;

  -- 8. Calculate Overdue Duration & Determine Fine Assessment
  IF v_now > v_booking.estimated_return_at THEN
    v_is_overdue := TRUE;
    v_calc_overdue_minutes := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_booking.estimated_return_at)) / 60)::integer);
  ELSE
    v_is_overdue := FALSE;
    v_calc_overdue_minutes := 0;
  END IF;

  IF p_projector_condition = 'DAMAGED' THEN
    v_fine_type := 'DAMAGE';
  ELSIF p_accessories_condition = 'INCOMPLETE' THEN
    v_fine_type := 'LOSS';
  ELSIF v_is_overdue THEN
    v_fine_type := 'LATE_RETURN';
  ELSE
    v_fine_type := 'NONE';
  END IF;

  -- Fine amount validation
  IF COALESCE(p_fine_amount, 0.00) < 0 THEN
    RAISE EXCEPTION 'PINJAM_ERR:FINE_AMOUNT_NEGATIVE' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(p_fine_amount, 0.00) > 0 THEN
    IF v_fine_type NOT IN ('DAMAGE', 'LOSS') THEN
      RAISE EXCEPTION 'PINJAM_ERR:MANUAL_FINE_NOT_ALLOWED' USING ERRCODE = 'P0001';
    END IF;

    IF v_clean_fine_notes IS NULL THEN
      RAISE EXCEPTION 'PINJAM_ERR:FINE_NOTES_REQUIRED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- 9. Atomically Update Loan to RETURNED
  UPDATE public.loans
  SET status = 'RETURNED',
      returned_at = v_now,
      return_processed_by = p_staff_user_id,
      return_received_by = p_returned_by,
      return_representative_name = v_clean_rep_name
  WHERE id = v_loan.id
  RETURNING * INTO v_loan;

  -- 10. Atomically Update Projector Physical Status
  UPDATE public.projectors
  SET physical_status = v_target_disposition
  WHERE id = v_proj.id
  RETURNING * INTO v_proj;

  -- 12. Insert Return Inspection Record
  INSERT INTO public.return_inspections (
    loan_id,
    projector_condition,
    accessories_condition,
    note,
    evidence_photo_storage_key,
    unit_disposition,
    inspected_by,
    inspected_at
  ) VALUES (
    v_loan.id,
    p_projector_condition,
    p_accessories_condition,
    v_clean_note,
    v_clean_evidence_key,
    v_target_disposition,
    p_staff_user_id,
    v_now
  )
  RETURNING * INTO v_inspection;

  -- 11. Mark QR Token return_used_at
  UPDATE public.qr_tokens
  SET return_used_at = v_now,
      loan_id = COALESCE(loan_id, v_loan.id)
  WHERE id = v_qr.id;

  -- 13. If disposition is MAINTENANCE, create maintenance record (prevent duplicates)
  IF v_target_disposition = 'MAINTENANCE' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.maintenance_records mr
      WHERE mr.projector_id = v_proj.id
        AND mr.status = 'IN_PROGRESS'
    ) THEN
      INSERT INTO public.maintenance_records (
        projector_id,
        reason,
        note,
        status,
        created_by,
        started_at
      ) VALUES (
        v_proj.id,
        'Pemeriksaan pengembalian unit ' || v_proj.asset_code || ': ' ||
        CASE WHEN p_projector_condition = 'DAMAGED' THEN 'Unit rusak. ' ELSE '' END ||
        CASE WHEN p_accessories_condition = 'INCOMPLETE' THEN 'Aksesori tidak lengkap. ' ELSE '' END ||
        COALESCE(v_clean_note, ''),
        v_clean_note,
        'IN_PROGRESS',
        p_staff_user_id,
        v_now
      );
    END IF;
  END IF;

  -- 14. Record Fine Details
  INSERT INTO public.loan_fines (
    loan_id,
    fine_type,
    amount,
    overdue_minutes,
    status,
    calculation_details,
    notes
  ) VALUES (
    v_loan.id,
    v_fine_type,
    COALESCE(p_fine_amount, 0.00),
    v_calc_overdue_minutes,
    CASE WHEN COALESCE(p_fine_amount, 0.00) > 0 THEN 'PENDING' ELSE 'EXEMPT' END,
    pg_catalog.jsonb_build_object(
      'is_overdue', v_is_overdue,
      'overdue_minutes', v_calc_overdue_minutes,
      'estimated_return_at', v_booking.estimated_return_at,
      'returned_at', v_now,
      'projector_condition', p_projector_condition,
      'accessories_condition', p_accessories_condition,
      'fine_policy', 'PRD_INITIAL_RELEASE_NO_AUTO_FINES'
    ),
    v_clean_fine_notes
  )
  RETURNING * INTO v_fine;

  -- 15. Write Audit Logs (Append-Only)
  -- A. Loan Return Confirmed
  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    actor_source,
    action,
    entity_type,
    entity_id,
    after_data,
    request_id
  ) VALUES (
    p_staff_user_id,
    v_staff.role,
    'API',
    'LOAN_RETURN_CONFIRMED',
    'LOAN',
    v_loan.id::text,
    pg_catalog.jsonb_build_object(
      'loan_id', v_loan.id,
      'booking_id', v_booking.id,
      'projector_id', v_proj.id,
      'returned_at', v_now,
      'returned_by', p_returned_by,
      'unit_disposition', v_target_disposition
    ),
    p_request_id
  );

  -- B. Loan Inspected
  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    actor_source,
    action,
    entity_type,
    entity_id,
    after_data,
    request_id
  ) VALUES (
    p_staff_user_id,
    v_staff.role,
    'API',
    'LOAN_INSPECTED',
    'RETURN_INSPECTION',
    v_inspection.id::text,
    pg_catalog.jsonb_build_object(
      'loan_id', v_loan.id,
      'projector_condition', p_projector_condition,
      'accessories_condition', p_accessories_condition,
      'unit_disposition', v_target_disposition,
      'has_evidence_photo', v_clean_evidence_key IS NOT NULL
    ),
    p_request_id
  );

  -- C. Loan Fine Recorded
  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    actor_source,
    action,
    entity_type,
    entity_id,
    after_data,
    request_id
  ) VALUES (
    p_staff_user_id,
    v_staff.role,
    'API',
    'LOAN_FINE_RECORDED',
    'LOAN',
    v_loan.id::text,
    pg_catalog.jsonb_build_object(
      'loan_id', v_loan.id,
      'fine_id', v_fine.id,
      'fine_type', v_fine.fine_type,
      'amount', v_fine.amount,
      'overdue_minutes', v_fine.overdue_minutes,
      'status', v_fine.status
    ),
    p_request_id
  );

  -- 16. Queue Transactional Email Notification in Outbox
  SELECT * INTO v_komting_user
  FROM public.users u
  WHERE u.id = v_loan.komting_id;

  INSERT INTO public.email_outbox (
    event_type,
    recipient,
    payload,
    deduplication_key
  ) VALUES (
    'LOAN_RETURNED',
    v_komting_user.email,
    pg_catalog.jsonb_build_object(
      'subject', 'Pengembalian Proyektor Berhasil — ' || v_booking.booking_code,
      'loan_id', v_loan.id,
      'booking_code', v_booking.booking_code,
      'projector_name', v_proj.name,
      'returned_at', v_now,
      'unit_disposition', v_target_disposition,
      'is_overdue', v_is_overdue,
      'overdue_minutes', v_calc_overdue_minutes
    ),
    'loan_returned:' || v_loan.id::text
  )
  ON CONFLICT (deduplication_key) DO NOTHING;

  -- 17. Return Structured Result
  RETURN pg_catalog.jsonb_build_object(
    'loan', pg_catalog.jsonb_build_object(
      'id', v_loan.id,
      'status', v_loan.status,
      'returned_at', v_loan.returned_at
    ),
    'inspection', pg_catalog.jsonb_build_object(
      'id', v_inspection.id,
      'projector_condition', v_inspection.projector_condition,
      'accessories_condition', v_inspection.accessories_condition,
      'unit_disposition', v_inspection.unit_disposition,
      'evidence_photo_storage_key', v_inspection.evidence_photo_storage_key,
      'inspected_at', v_inspection.inspected_at
    ),
    'projector', pg_catalog.jsonb_build_object(
      'id', v_proj.id,
      'physical_status', v_proj.physical_status
    ),
    'fine', pg_catalog.jsonb_build_object(
      'id', v_fine.id,
      'fine_type', v_fine.fine_type,
      'amount', v_fine.amount,
      'overdue_minutes', v_fine.overdue_minutes,
      'status', v_fine.status
    )
  );
END;
$$;

-- Serialize borrower eligibility with late pickup, including bookings on another unit.
CREATE OR REPLACE FUNCTION public.rpc_komting_create_booking(
  p_komting_user_id UUID,
  p_projector_id UUID,
  p_booking_date DATE,
  p_start_time TIME WITHOUT TIME ZONE,
  p_estimated_return_at TIMESTAMPTZ,
  p_operating_hours_snapshot JSONB,
  p_pickup_window_start_at TIMESTAMPTZ,
  p_pickup_window_end_at TIMESTAMPTZ,
  p_qr_token_hash TEXT,
  p_qr_expires_at TIMESTAMPTZ,
  p_request_id TEXT DEFAULT 'req_internal'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user public.users%ROWTYPE;
  v_assignment public.komting_assignments%ROWTYPE;
  v_proj public.projectors%ROWTYPE;
  v_has_active_booking BOOLEAN := FALSE;
  v_has_active_loan BOOLEAN := FALSE;
  v_booking public.bookings%ROWTYPE;
  v_booking_code TEXT;
  v_today_jakarta DATE;
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_retry_count INT := 0;
BEGIN
  IF p_komting_user_id IS NULL OR p_projector_id IS NULL OR p_booking_date IS NULL OR p_start_time IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  -- 1. Validate Komting User & Role
  SELECT * INTO v_user
  FROM public.users u
  WHERE u.id = p_komting_user_id FOR NO KEY UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_user.account_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'PINJAM_ERR:ACCOUNT_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;

  IF v_user.role <> 'KOMTING' THEN
    RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;

  -- 2. Validate Active Komting Assignment
  SELECT * INTO v_assignment
  FROM public.komting_assignments ka
  WHERE ka.user_id = p_komting_user_id
    AND ka.status = 'ACTIVE'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:KOMTING_ASSIGNMENT_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  -- 3. Check Single Active Booking Limit (CONFIRMED)
  SELECT EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.komting_id = p_komting_user_id
      AND b.status = 'CONFIRMED'
  ) INTO v_has_active_booking;

  IF v_has_active_booking THEN
    RAISE EXCEPTION 'PINJAM_ERR:ACTIVE_BOOKING_EXISTS' USING ERRCODE = 'P0001';
  END IF;

  -- 4. Check Single Active Loan Limit (ACTIVE)
  SELECT EXISTS (
    SELECT 1 FROM public.loans l
    WHERE l.komting_id = p_komting_user_id
      AND l.status = 'ACTIVE'
  ) INTO v_has_active_loan;

  IF v_has_active_loan THEN
    RAISE EXCEPTION 'PINJAM_ERR:ACTIVE_LOAN_EXISTS' USING ERRCODE = 'P0001';
  END IF;

  -- 5. Lock and Validate Projector Status
  SELECT * INTO v_proj
  FROM public.projectors p
  WHERE p.id = p_projector_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_proj.is_active THEN
    RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_BOOKABLE' USING ERRCODE = 'P0001';
  END IF;

  v_today_jakarta := (v_now AT TIME ZONE 'Asia/Jakarta')::date;

  IF p_booking_date = v_today_jakarta THEN
    IF v_proj.physical_status <> 'AVAILABLE' THEN
      RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_BOOKABLE' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF v_proj.physical_status IN ('MAINTENANCE', 'INACTIVE') THEN
      RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_BOOKABLE' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- 6. Generate unique booking code
  LOOP
    v_booking_code := 'BKG-' || to_char(p_booking_date, 'YYYYMMDD') || '-' ||
                      upper(substring(gen_random_uuid()::text, 1, 4));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.booking_code = v_booking_code);
    v_retry_count := v_retry_count + 1;
    IF v_retry_count > 10 THEN
      RAISE EXCEPTION 'PINJAM_ERR:BOOKING_CODE_COLLISION' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- 7. Insert Booking (Trigger syncs start_at and validates calendar bounds)
  INSERT INTO public.bookings (
    booking_code,
    komting_id,
    projector_id,
    booking_date,
    start_time,
    start_at,
    estimated_return_at,
    status,
    operating_hours_snapshot,
    pickup_window_start_at,
    pickup_window_end_at
  ) VALUES (
    v_booking_code,
    p_komting_user_id,
    p_projector_id,
    p_booking_date,
    p_start_time,
    (p_booking_date + p_start_time) AT TIME ZONE 'Asia/Jakarta',
    p_estimated_return_at,
    'CONFIRMED',
    p_operating_hours_snapshot,
    p_pickup_window_start_at,
    p_pickup_window_end_at
  )
  RETURNING * INTO v_booking;

  -- 8. Create QR Token Record if token hash provided
  IF p_qr_token_hash IS NOT NULL AND btrim(p_qr_token_hash) <> '' THEN
    INSERT INTO public.qr_tokens (
      booking_id,
      token_hash,
      scope,
      expires_at
    ) VALUES (
      v_booking.id,
      p_qr_token_hash,
      'PICKUP_AND_RETURN',
      p_qr_expires_at
    );
  END IF;

  -- 9. Insert Audit Log
  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    actor_source,
    action,
    entity_type,
    entity_id,
    after_data,
    request_id
  ) VALUES (
    p_komting_user_id,
    'KOMTING',
    'API',
    'BOOKING_CREATED',
    'BOOKING',
    v_booking.id::text,
    pg_catalog.jsonb_build_object(
      'booking_code', v_booking.booking_code,
      'projector_id', v_booking.projector_id,
      'booking_date', v_booking.booking_date::text,
      'start_time', v_booking.start_time::text,
      'estimated_return_at', v_booking.estimated_return_at,
      'status', v_booking.status
    ),
    p_request_id
  );

  -- 10. Queue Transactional Notification in Email Outbox
  INSERT INTO public.email_outbox (
    event_type,
    recipient,
    payload,
    deduplication_key
  ) VALUES (
    'BOOKING_CONFIRMED',
    v_user.email,
    pg_catalog.jsonb_build_object(
      'subject', 'Konfirmasi Booking Proyektor ' || v_booking.booking_code,
      'booking_id', v_booking.id,
      'booking_code', v_booking.booking_code,
      'projector_name', v_proj.name,
      'booking_date', v_booking.booking_date::text,
      'start_time', v_booking.start_time::text,
      'pickup_window_start_at', v_booking.pickup_window_start_at,
      'pickup_window_end_at', v_booking.pickup_window_end_at
    ),
    'booking_confirmed:' || v_booking.id::text
  )
  ON CONFLICT (deduplication_key) DO NOTHING;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_booking.id,
    'booking_code', v_booking.booking_code,
    'komting_id', v_booking.komting_id,
    'projector_id', v_booking.projector_id,
    'booking_date', v_booking.booking_date::text,
    'start_time', v_booking.start_time::text,
    'start_at', v_booking.start_at,
    'estimated_return_at', v_booking.estimated_return_at,
    'status', v_booking.status,
    'pickup_window', pg_catalog.jsonb_build_object(
      'opens_at', v_booking.pickup_window_start_at,
      'closes_at', v_booking.pickup_window_end_at
    ),
    'created_at', v_booking.created_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.guard_qr_token_lifecycle() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.rpc_staff_confirm_return(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,NUMERIC,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_staff_confirm_return(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,NUMERIC,TEXT,TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.rpc_komting_create_booking(UUID,UUID,DATE,TIME,TIMESTAMPTZ,JSONB,TIMESTAMPTZ,TIMESTAMPTZ,TEXT,TIMESTAMPTZ,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_komting_create_booking(UUID,UUID,DATE,TIME,TIMESTAMPTZ,JSONB,TIMESTAMPTZ,TIMESTAMPTZ,TEXT,TIMESTAMPTZ,TEXT) TO service_role;
-- Preserve normal endpoint semantics; recheck clock after locks and require QR possession.
CREATE OR REPLACE FUNCTION public.rpc_staff_confirm_pickup(
  p_booking_id UUID,
  p_staff_user_id UUID,
  p_qr_payload_hash TEXT,
  p_received_by TEXT,
  p_representative_name TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_request_id TEXT DEFAULT 'req_internal'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff public.users%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_proj public.projectors%ROWTYPE;
  v_qr public.qr_tokens%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_borrower UUID;
  v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
  v_clean_rep_name TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_representative_name, '')), '');
BEGIN
  IF p_booking_id IS NULL OR p_staff_user_id IS NULL OR p_received_by IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  IF p_received_by NOT IN ('KOMTING', 'REPRESENTATIVE') THEN
    RAISE EXCEPTION 'PINJAM_ERR:INVALID_REQUEST' USING ERRCODE = 'P0001';
  END IF;

  IF p_received_by = 'REPRESENTATIVE' AND v_clean_rep_name IS NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:REPRESENTATIVE_NAME_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  -- 1. Validate Staff
  SELECT * INTO v_staff
  FROM public.users u
  WHERE u.id = p_staff_user_id FOR SHARE;

  IF NOT FOUND OR v_staff.role NOT IN ('STAFF', 'ADMIN') OR v_staff.account_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;

  -- Same borrower-first lock protocol as late pickup and booking creation; no eligibility override.
  SELECT komting_id INTO v_borrower FROM public.bookings WHERE id=p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_ERR:BOOKING_NOT_FOUND'; END IF;
  PERFORM 1 FROM public.users WHERE id=v_borrower FOR NO KEY UPDATE;

  -- 2. Lock Booking
  SELECT * INTO v_booking
  FROM public.bookings b
  WHERE b.id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:BOOKING_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_booking.status <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'PINJAM_ERR:BOOKING_NOT_CONFIRMED' USING ERRCODE = 'P0001';
  END IF;

  v_now := pg_catalog.clock_timestamp();

  -- 3. Check Pickup Window Tolerance
  IF v_now < v_booking.pickup_window_start_at THEN
    RAISE EXCEPTION 'PINJAM_ERR:PICKUP_WINDOW_NOT_OPEN' USING ERRCODE = 'P0001';
  END IF;

  IF v_now > v_booking.pickup_window_end_at THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_EXPIRED' USING ERRCODE = 'P0001';
  END IF;

  -- 4. Lock and Validate Projector
  SELECT * INTO v_proj
  FROM public.projectors p
  WHERE p.id = v_booking.projector_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_proj.physical_status <> 'AVAILABLE' OR NOT v_proj.is_active THEN
    RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_AVAILABLE' USING ERRCODE = 'P0001';
  END IF;

  -- 5. Validate QR Token
  SELECT * INTO v_qr
  FROM public.qr_tokens qt
  WHERE qt.booking_id = v_booking.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF p_qr_payload_hash IS NULL OR p_qr_payload_hash !~ '^[a-f0-9]{64}$' OR v_qr.token_hash IS DISTINCT FROM p_qr_payload_hash THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_PAYLOAD_MISMATCH' USING ERRCODE = 'P0001';
  END IF;

  v_now := pg_catalog.clock_timestamp();
  IF v_now < v_booking.pickup_window_start_at OR v_now > v_booking.pickup_window_end_at THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_EXPIRED';
  END IF;
  IF v_qr.scope NOT IN ('PICKUP','PICKUP_AND_RETURN') THEN RAISE EXCEPTION 'PINJAM_ERR:QR_PAYLOAD_MISMATCH'; END IF;
  IF v_qr.revoked_at IS NOT NULL OR v_now > v_qr.expires_at THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_EXPIRED' USING ERRCODE = 'P0001';
  END IF;

  IF v_qr.pickup_used_at IS NOT NULL THEN
    RAISE EXCEPTION 'PINJAM_ERR:QR_ALREADY_USED' USING ERRCODE = 'P0001';
  END IF;

  -- 6. Transition Booking to FULFILLED
  UPDATE public.bookings
  SET status = 'FULFILLED'
  WHERE id = v_booking.id
  RETURNING * INTO v_booking;

  -- 7. Transition Projector to BORROWED
  UPDATE public.projectors
  SET physical_status = 'BORROWED'
  WHERE id = v_proj.id
  RETURNING * INTO v_proj;

  -- 8. Create ACTIVE Loan
  INSERT INTO public.loans (
    booking_id,
    projector_id,
    komting_id,
    status,
    picked_up_at,
    pickup_processed_by,
    pickup_received_by,
    representative_name
  ) VALUES (
    v_booking.id,
    v_proj.id,
    v_booking.komting_id,
    'ACTIVE',
    v_now,
    p_staff_user_id,
    p_received_by,
    v_clean_rep_name
  )
  RETURNING * INTO v_loan;

  -- 9. Update QR Token with pickup timestamp and loan binding
  UPDATE public.qr_tokens
  SET pickup_used_at = v_now,
      loan_id = v_loan.id
  WHERE id = v_qr.id;

  -- 10. Write Audit Log with standardized action LOAN_PICKUP_CONFIRMED
  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    actor_source,
    action,
    entity_type,
    entity_id,
    after_data,
    request_id
  ) VALUES (
    p_staff_user_id,
    v_staff.role,
    'API',
    'LOAN_PICKUP_CONFIRMED',
    'LOAN',
    v_loan.id::text,
    pg_catalog.jsonb_build_object(
      'booking_id', v_booking.id,
      'loan_id', v_loan.id,
      'projector_id', v_proj.id,
      'received_by', p_received_by,
      'representative_name', v_clean_rep_name,
      'picked_up_at', v_now
    ),
    p_request_id
  );

  -- 11. Queue Loan Started Notification in Email Outbox
  INSERT INTO public.email_outbox (
    event_type,
    recipient,
    payload,
    deduplication_key
  ) VALUES (
    'LOAN_STARTED',
    (SELECT email FROM public.users WHERE id = v_booking.komting_id),
    pg_catalog.jsonb_build_object(
      'subject', 'Peminjaman Proyektor Aktif — ' || v_booking.booking_code,
      'loan_id', v_loan.id,
      'booking_code', v_booking.booking_code,
      'projector_name', v_proj.name,
      'picked_up_at', v_now
    ),
    'loan_started:' || v_loan.id::text
  )
  ON CONFLICT (deduplication_key) DO NOTHING;

  RETURN pg_catalog.jsonb_build_object(
    'booking', pg_catalog.jsonb_build_object(
      'id', v_booking.id,
      'status', v_booking.status
    ),
    'loan', pg_catalog.jsonb_build_object(
      'id', v_loan.id,
      'status', v_loan.status,
      'picked_up_at', v_loan.picked_up_at
    ),
    'projector', pg_catalog.jsonb_build_object(
      'id', v_proj.id,
      'physical_status', v_proj.physical_status
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_staff_confirm_pickup(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_staff_confirm_pickup(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TEXT) TO service_role;
COMMIT;
