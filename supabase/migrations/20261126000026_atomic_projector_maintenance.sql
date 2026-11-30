-- Draft026: atomic maintenance and PRD7.13.5 cancellation. No existing data rewritten.
-- Independent of registration025; requires baseline001-024.
BEGIN;
CREATE FUNCTION public.maintenance_actor(p_actor UUID,p_generation INTEGER)
RETURNS public.users LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; BEGIN
 SELECT * INTO u FROM public.users WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR u.role NOT IN ('STAFF','ADMIN') OR u.account_status<>'ACTIVE'
  OR (u.role='STAFF' AND p_generation IS DISTINCT FROM u.staff_access_generation) THEN
  RAISE EXCEPTION 'PINJAM_MAINTENANCE:FORBIDDEN';END IF;
 RETURN u;
END $$;
REVOKE ALL ON FUNCTION public.maintenance_actor(UUID,INTEGER) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.cancel_bookings_for_maintenance(p_projector UUID,p_actor UUID,p_reason TEXT,p_request TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE b public.bookings%ROWTYPE; u public.users%ROWTYPE; p public.projectors%ROWTYPE; n INTEGER:=0; t TIMESTAMPTZ; BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:TRANSACTION_CONFLICT' USING ERRCODE='40001';END IF;
 SELECT * INTO u FROM public.users WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR u.role NOT IN ('STAFF','ADMIN') OR u.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:FORBIDDEN';END IF;
 SELECT * INTO p FROM public.projectors WHERE id=p_projector FOR UPDATE;
 IF NOT FOUND OR p.physical_status<>'MAINTENANCE' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:INVALID_STATE';END IF;
 t:=clock_timestamp();
 -- No maintenance end estimate exists: every unpicked CONFIRMED allocation
 -- with a remaining pickup window or future estimated return is affected. Historical,
 -- CANCELLED, EXPIRED and FULFILLED rows are never rewritten.
 -- Pickup/cancel/expiry may own booking/QR before waiting on the projector.
 -- NOWAIT fails the whole caller transaction rather than creating a lock cycle.
 FOR b IN SELECT * FROM public.bookings WHERE projector_id=p.id AND status='CONFIRMED'
   AND (estimated_return_at>t OR pickup_window_end_at>t) ORDER BY id FOR UPDATE NOWAIT LOOP
  PERFORM 1 FROM public.qr_tokens WHERE booking_id=b.id ORDER BY id FOR UPDATE NOWAIT;
  UPDATE public.bookings SET status='CANCELLED',cancelled_at=t,cancelled_by=p_actor,cancel_reason=p_reason WHERE id=b.id;
  UPDATE public.qr_tokens SET revoked_at=t WHERE booking_id=b.id AND revoked_at IS NULL;
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,reason,request_id)
   VALUES(p_actor,u.role,'API','BOOKING_CANCELLED','BOOKING',b.id::text,
    jsonb_build_object('status',b.status),jsonb_build_object('status','CANCELLED','cancelled_at',t,'cause','MAINTENANCE','projector_id',p.id),p_reason,p_request);
  INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
   SELECT 'BOOKING_CANCELLED',email,jsonb_build_object('booking_id',b.id,'booking_code',b.booking_code,'cancel_reason',p_reason,'cancelled_at',t,'cause','MAINTENANCE'),'booking_cancelled:'||b.id::text
   FROM public.users WHERE id=b.komting_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:RECIPIENT_NOT_FOUND';END IF;
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.cancel_bookings_for_maintenance(UUID,UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.rpc_staff_start_maintenance(p_projector UUID,p_actor UUID,p_reason TEXT,p_note TEXT,p_request TEXT,p_generation INTEGER DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE;p public.projectors%ROWTYPE;m public.maintenance_records%ROWTYPE;n INTEGER;t TIMESTAMPTZ;BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:TRANSACTION_CONFLICT' USING ERRCODE='40001';END IF;
 IF p_projector IS NULL OR coalesce(length(btrim(p_reason)),0)<5 OR p_request IS NULL OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:INVALID_REQUEST';END IF;
 u:=public.maintenance_actor(p_actor,p_generation);
 SELECT * INTO p FROM public.projectors WHERE id=p_projector FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:PROJECTOR_NOT_FOUND';END IF;
 IF NOT p.is_active THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:PROJECTOR_INACTIVE';END IF;
 IF p.physical_status='BORROWED' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:PROJECTOR_BORROWED';END IF;
 IF EXISTS(SELECT 1 FROM public.loans WHERE projector_id=p.id AND status='ACTIVE') THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:ACTIVE_LOAN_EXISTS';END IF;
 IF EXISTS(SELECT 1 FROM public.maintenance_records WHERE projector_id=p.id AND status='IN_PROGRESS') THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:MAINTENANCE_ALREADY_ACTIVE';END IF;
 t:=clock_timestamp();
 UPDATE public.projectors SET physical_status='MAINTENANCE' WHERE id=p.id;
 INSERT INTO public.maintenance_records(projector_id,reason,note,status,created_by,started_at)
  VALUES(p.id,btrim(p_reason),nullif(btrim(p_note),''),'IN_PROGRESS',u.id,t) RETURNING * INTO m;
 n:=public.cancel_bookings_for_maintenance(p.id,u.id,btrim(p_reason),p_request);
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,reason,request_id)
  VALUES(u.id,u.role,'API','PROJECTOR_MAINTENANCE','PROJECTOR',p.id::text,jsonb_build_object('physical_status',p.physical_status),
   jsonb_build_object('physical_status','MAINTENANCE','maintenance_id',m.id,'cancelled_booking_count',n),btrim(p_reason),p_request);
 RETURN to_jsonb(m);
END $$;
REVOKE ALL ON FUNCTION public.rpc_staff_start_maintenance(UUID,UUID,TEXT,TEXT,TEXT,INTEGER) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_staff_start_maintenance(UUID,UUID,TEXT,TEXT,TEXT,INTEGER) TO service_role;

CREATE FUNCTION public.rpc_staff_complete_maintenance(p_maintenance UUID,p_actor UUID,p_resolution TEXT,p_available BOOLEAN,p_request TEXT,p_generation INTEGER DEFAULT 0)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE;p public.projectors%ROWTYPE;m public.maintenance_records%ROWTYPE;old_row JSONB;projector UUID;BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:TRANSACTION_CONFLICT' USING ERRCODE='40001';END IF;
 IF p_maintenance IS NULL OR coalesce(length(btrim(p_resolution)),0)<1 OR p_available IS NULL OR p_request IS NULL OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:INVALID_REQUEST';END IF;
 u:=public.maintenance_actor(p_actor,p_generation);
 SELECT projector_id INTO projector FROM public.maintenance_records WHERE id=p_maintenance;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:MAINTENANCE_NOT_FOUND';END IF;
 SELECT * INTO p FROM public.projectors WHERE id=projector FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:PROJECTOR_NOT_FOUND';END IF;
 SELECT * INTO m FROM public.maintenance_records WHERE id=p_maintenance FOR UPDATE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:MAINTENANCE_NOT_FOUND';END IF;
 IF m.status IS DISTINCT FROM 'IN_PROGRESS' THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:MAINTENANCE_ALREADY_COMPLETED';END IF;
 IF EXISTS(SELECT 1 FROM public.loans WHERE projector_id=p.id AND status='ACTIVE') THEN RAISE EXCEPTION 'PINJAM_MAINTENANCE:ACTIVE_LOAN_EXISTS';END IF;
 old_row:=to_jsonb(m);
 UPDATE public.maintenance_records SET status='COMPLETED',resolution_note=btrim(p_resolution),completed_by=u.id,completed_at=clock_timestamp() WHERE id=m.id RETURNING * INTO m;
 IF p_available THEN UPDATE public.projectors SET physical_status='AVAILABLE' WHERE id=p.id;END IF;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,request_id)
  VALUES(u.id,u.role,'API','MAINTENANCE_COMPLETED','MAINTENANCE',m.id::text,old_row,to_jsonb(m)||jsonb_build_object('set_projector_available',p_available),p_request);
 RETURN to_jsonb(m);
END $$;
REVOKE ALL ON FUNCTION public.rpc_staff_complete_maintenance(UUID,UUID,TEXT,BOOLEAN,TEXT,INTEGER) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_staff_complete_maintenance(UUID,UUID,TEXT,BOOLEAN,TEXT,INTEGER) TO service_role;

-- Return signature and validation preserved from020; only cancellation hook added.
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
SET lock_timeout = '5s'
AS $$
DECLARE
  v_staff public.users%ROWTYPE;
  v_komting_user public.users%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_proj public.projectors%ROWTYPE;
  v_qr public.qr_tokens%ROWTYPE;
  v_maintenance_cancelled INTEGER;
  v_maintenance_id UUID;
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

  IF v_target_disposition = 'MAINTENANCE' THEN
    v_maintenance_cancelled:=public.cancel_bookings_for_maintenance(v_proj.id,p_staff_user_id,
      'Unit tidak tersedia karena maintenance setelah inspeksi pengembalian.',p_request_id);
    SELECT id INTO STRICT v_maintenance_id FROM public.maintenance_records WHERE projector_id=v_proj.id AND status='IN_PROGRESS';
    INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,reason,request_id)
     VALUES(p_staff_user_id,v_staff.role,'API','PROJECTOR_MAINTENANCE','PROJECTOR',v_proj.id::text,
       jsonb_build_object('physical_status','BORROWED'),
       jsonb_build_object('physical_status','MAINTENANCE','maintenance_id',v_maintenance_id,'loan_id',v_loan.id,'cancelled_booking_count',v_maintenance_cancelled),
       'Hasil inspeksi pengembalian membutuhkan maintenance.',p_request_id);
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
REVOKE ALL ON FUNCTION public.rpc_staff_confirm_return(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,NUMERIC,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_staff_confirm_return(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,NUMERIC,TEXT,TEXT) TO service_role;
COMMIT;
