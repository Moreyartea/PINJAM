DO $$ BEGIN
 IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_026' THEN RAISE EXCEPTION 'Refusing nonlocal maintenance test';END IF;
END $$;
CREATE FUNCTION public.local_m_ok(v BOOLEAN,m TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN IF v IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'FAILED: %',m;END IF;END $$;
CREATE FUNCTION public.local_m_error(s TEXT,expected TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE s;EXCEPTION WHEN OTHERS THEN IF position(expected in SQLERRM)>0 THEN RETURN;END IF;RAISE;END;
 RAISE EXCEPTION 'Expected rejection %',expected;
END $$;
INSERT INTO public.users(id,email,full_name,role,account_status) VALUES
 ('11111111-1111-4111-8111-111111111111','admin@local.invalid','Admin','ADMIN','ACTIVE'),
 ('11111111-1111-4111-8111-111111111112','staff@local.invalid','Staff','STAFF','ACTIVE') ON CONFLICT(id) DO NOTHING;
CREATE FUNCTION public.local_maintenance_booking(tag TEXT,unit UUID DEFAULT NULL,current_window BOOLEAN DEFAULT false)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE k UUID; b UUID;proj UUID:=unit;starts TIMESTAMPTZ; BEGIN
 INSERT INTO public.classes(name,status) VALUES(tag,'ACTIVE');
 INSERT INTO public.users(email,full_name,role,account_status) VALUES(tag||'@local.invalid',tag,'KOMTING','ACTIVE') RETURNING id INTO k;
 INSERT INTO public.komting_assignments(user_id,class_name,status,started_at) VALUES(k,tag,'ACTIVE',clock_timestamp());
 IF proj IS NULL THEN INSERT INTO public.projectors(asset_code,name) VALUES(tag,tag) RETURNING id INTO proj;END IF;
 starts:=CASE WHEN current_window THEN date_trunc('minute',clock_timestamp())+interval '1 minute' ELSE (((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date+1)+time '09:00') AT TIME ZONE 'Asia/Jakarta' END;
 -- Keep current-window fixtures valid near midnight WIB; production same-date validation stays unchanged.
 INSERT INTO public.bookings(booking_code,komting_id,projector_id,booking_date,start_time,estimated_return_at,status,operating_hours_snapshot,pickup_window_start_at,pickup_window_end_at)
 VALUES(tag,k,proj,(starts AT TIME ZONE 'Asia/Jakarta')::date,(starts AT TIME ZONE 'Asia/Jakarta')::time,least(starts+interval '1 hour',(((starts AT TIME ZONE 'Asia/Jakarta')::date+time '23:59:59.999999') AT TIME ZONE 'Asia/Jakarta')),'CONFIRMED','{}',starts-interval '30 minutes',starts+interval '15 minutes') RETURNING id INTO b;
 INSERT INTO public.qr_tokens(booking_id,token_hash,scope,expires_at) VALUES(b,encode(sha256(convert_to(tag,'UTF8')),'hex'),'PICKUP_AND_RETURN',starts+interval '15 minutes');
 RETURN b;
END $$;
CREATE FUNCTION public.local_maintenance_fault() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
 IF (TG_TABLE_NAME='audit_logs' AND current_setting('pinjam.maintenance_fault',true)='audit') OR
    (TG_TABLE_NAME='email_outbox' AND current_setting('pinjam.maintenance_fault',true)='outbox') THEN RAISE EXCEPTION 'INJECTED_MAINTENANCE_FAULT';END IF;RETURN NEW;
END $$;
CREATE TRIGGER maintenance_audit_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_maintenance_fault();
CREATE TRIGGER maintenance_outbox_fault BEFORE INSERT ON public.email_outbox FOR EACH ROW EXECUTE FUNCTION public.local_maintenance_fault();
DO $$ DECLARE staff UUID:='11111111-1111-4111-8111-111111111112';p UUID;b UUID;m UUID;r JSONB;f TEXT;role_name TEXT;BEGIN
 INSERT INTO public.projectors(asset_code,name) VALUES('NORMAL-MAINT','Normal maintenance') RETURNING id INTO p;
 r:=public.rpc_staff_start_maintenance(p,staff,'Normal maintenance reason',NULL,'normal',0);m:=(r->>'id')::UUID;
 PERFORM public.local_m_ok((SELECT physical_status='MAINTENANCE' FROM public.projectors WHERE id=p),'unit maintenance');
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_start_maintenance(%L,%L,''Duplicate maintenance'',NULL,''duplicate'',0)',p,staff),'MAINTENANCE_ALREADY_ACTIVE');
 PERFORM set_config('pinjam.maintenance_fault','audit',true);
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_complete_maintenance(%L,%L,''Complete safely'',true,''fault'',0)',m,staff),'INJECTED_MAINTENANCE_FAULT');
 PERFORM public.local_m_ok((SELECT status='IN_PROGRESS' FROM public.maintenance_records WHERE id=m),'complete rollback record');
 PERFORM public.local_m_ok((SELECT physical_status='MAINTENANCE' FROM public.projectors WHERE id=p),'complete rollback unit');
 PERFORM set_config('pinjam.maintenance_fault','off',true);
 PERFORM public.rpc_staff_complete_maintenance(m,staff,'Unit is fit for service',true,'complete',0);
 PERFORM public.local_m_ok((SELECT physical_status='AVAILABLE' FROM public.projectors WHERE id=p),'complete makes available');
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_complete_maintenance(%L,%L,''Duplicate completion'',true,''duplicate'',0)',m,staff),'MAINTENANCE_ALREADY_COMPLETED');
 b:=public.local_maintenance_booking('cancel-maintenance');SELECT projector_id INTO p FROM public.bookings WHERE id=b;
 PERFORM public.rpc_staff_start_maintenance(p,staff,'Unit requires maintenance',NULL,'cancel',0);
 PERFORM public.local_m_ok((SELECT status='CANCELLED' AND cancelled_by=staff FROM public.bookings WHERE id=b),'booking cancelled');
 PERFORM public.local_m_ok((SELECT revoked_at IS NOT NULL FROM public.qr_tokens WHERE booking_id=b),'QR revoked');
 PERFORM public.local_m_ok((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='booking_cancelled:'||b::text AND payload->>'cancel_reason'='Unit requires maintenance'),'one cancellation email');
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_confirm_pickup(%L,%L,%L,''KOMTING'')',b,staff,encode(sha256(convert_to('cancel-maintenance','UTF8')),'hex')),'BOOKING_NOT_CONFIRMED');
 FOREACH f IN ARRAY ARRAY['public.rpc_staff_start_maintenance(uuid,uuid,text,text,text,integer)','public.rpc_staff_complete_maintenance(uuid,uuid,text,boolean,text,integer)'] LOOP
  PERFORM public.local_m_ok((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] FROM pg_proc WHERE oid=f::regprocedure),'safe definer');
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP PERFORM public.local_m_ok(NOT has_function_privilege(role_name,f,'EXECUTE'),'client RPC denied');END LOOP;
  PERFORM public.local_m_ok(has_function_privilege('service_role',f,'EXECUTE'),'service RPC allowed');
 END LOOP;
 PERFORM public.local_m_ok(NOT has_function_privilege('service_role','public.cancel_bookings_for_maintenance(uuid,uuid,text,text)','EXECUTE'),'helper private');
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_start_maintenance(%L,%L,''Wrong actor generation'',NULL,''generation'',9)',p,staff),'FORBIDDEN');
END $$;
DO $$ DECLARE staff UUID:='11111111-1111-4111-8111-111111111112';b UUID;p UUID;fault TEXT;n BIGINT;BEGIN
 FOREACH fault IN ARRAY ARRAY['audit','outbox'] LOOP
  b:=public.local_maintenance_booking('rollback-'||fault);SELECT projector_id INTO p FROM public.bookings WHERE id=b;
  SELECT count(*) INTO n FROM public.audit_logs;
  PERFORM set_config('pinjam.maintenance_fault',fault,true);
  PERFORM public.local_m_error(format('SELECT public.rpc_staff_start_maintenance(%L,%L,''Rollback maintenance reason'',NULL,''fault'',0)',p,staff),'INJECTED_MAINTENANCE_FAULT');
  PERFORM public.local_m_ok((SELECT physical_status='AVAILABLE' FROM public.projectors WHERE id=p),'start rollback physical status');
  PERFORM public.local_m_ok(NOT EXISTS(SELECT 1 FROM public.maintenance_records WHERE projector_id=p),'start rollback record');
  PERFORM public.local_m_ok((SELECT status='CONFIRMED' FROM public.bookings WHERE id=b),'start rollback cancellation');
  PERFORM public.local_m_ok((SELECT revoked_at IS NULL FROM public.qr_tokens WHERE booking_id=b),'start rollback QR');
  PERFORM public.local_m_ok((SELECT count(*)=n FROM public.audit_logs),'start rollback audits');
  PERFORM public.local_m_ok(NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE deduplication_key='booking_cancelled:'||b::text),'start rollback outbox');
  PERFORM set_config('pinjam.maintenance_fault','off',true);
 END LOOP;
END $$;
DO $$ DECLARE staff UUID:='11111111-1111-4111-8111-111111111112';b UUID;future UUID;p UUID;loan UUID;r JSONB;n BIGINT;BEGIN
 b:=public.local_maintenance_booking('damaged-return',NULL,true);SELECT projector_id INTO p FROM public.bookings WHERE id=b;
 r:=public.rpc_staff_confirm_pickup(b,staff,encode(sha256(convert_to('damaged-return','UTF8')),'hex'),'KOMTING');loan:=(r->'loan'->>'id')::UUID;
 future:=public.local_maintenance_booking('future-damaged',p,false);
 SELECT count(*) INTO n FROM public.audit_logs;
 PERFORM set_config('pinjam.maintenance_fault','outbox',true);
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_confirm_return(%L,%L,%L,''KOMTING'',NULL,''DAMAGED'',''COMPLETE'',''MAINTENANCE'',''Damaged unit'',''local/photo.jpg'')',loan,staff,encode(sha256(convert_to('damaged-return','UTF8')),'hex')),'INJECTED_MAINTENANCE_FAULT');
 PERFORM public.local_m_ok((SELECT status='ACTIVE' FROM public.loans WHERE id=loan),'return failure keeps loan active');
 PERFORM public.local_m_ok((SELECT physical_status='BORROWED' FROM public.projectors WHERE id=p),'return failure keeps unit borrowed');
 PERFORM public.local_m_ok(NOT EXISTS(SELECT 1 FROM public.return_inspections WHERE loan_id=loan),'return inspection rollback');
 PERFORM public.local_m_ok(NOT EXISTS(SELECT 1 FROM public.loan_fines WHERE loan_id=loan),'return fine rollback');
 PERFORM public.local_m_ok(NOT EXISTS(SELECT 1 FROM public.maintenance_records WHERE projector_id=p),'return maintenance rollback');
 PERFORM public.local_m_ok((SELECT count(*)=n FROM public.audit_logs),'return audit rollback');
 PERFORM public.local_m_ok((SELECT status='CONFIRMED' FROM public.bookings WHERE id=future),'future cancellation rollback');
 PERFORM set_config('pinjam.maintenance_fault','off',true);
 PERFORM public.rpc_staff_confirm_return(loan,staff,encode(sha256(convert_to('damaged-return','UTF8')),'hex'),'KOMTING',NULL,'DAMAGED','COMPLETE','MAINTENANCE','Damaged unit','local/photo.jpg');
 PERFORM public.local_m_ok((SELECT status='RETURNED' FROM public.loans WHERE id=loan),'return complete');
 PERFORM public.local_m_ok((SELECT status='FULFILLED' FROM public.bookings WHERE id=b),'fulfilled history preserved');
 PERFORM public.local_m_ok((SELECT revoked_at IS NULL AND return_used_at IS NOT NULL FROM public.qr_tokens WHERE booking_id=b),'original return QR unchanged');
 PERFORM public.local_m_ok((SELECT status='CANCELLED' FROM public.bookings WHERE id=future),'future booking cancelled by damaged return');
 PERFORM public.local_m_ok((SELECT physical_status='MAINTENANCE' FROM public.projectors WHERE id=p),'return unit maintenance');
END $$;
DO $$ DECLARE b UUID;p UUID;future UUID;loan UUID;r JSONB;staff UUID:='11111111-1111-4111-8111-111111111112';BEGIN
 b:=public.local_maintenance_booking('normal-return',NULL,true);SELECT projector_id INTO p FROM public.bookings WHERE id=b;
 r:=public.rpc_staff_confirm_pickup(b,staff,encode(sha256(convert_to('normal-return','UTF8')),'hex'),'KOMTING');loan:=(r->'loan'->>'id')::UUID;
 future:=public.local_maintenance_booking('future-normal',p,false);
 PERFORM public.rpc_staff_confirm_return(loan,staff,encode(sha256(convert_to('normal-return','UTF8')),'hex'),'KOMTING');
 PERFORM public.local_m_ok((SELECT physical_status='AVAILABLE' FROM public.projectors WHERE id=p),'normal return immediately available');
 PERFORM public.local_m_ok((SELECT status='CONFIRMED' FROM public.bookings WHERE id=future),'normal return preserves future booking');
 PERFORM public.local_m_ok((SELECT revoked_at IS NULL FROM public.qr_tokens WHERE booking_id=future),'normal return preserves future QR');
 PERFORM public.local_m_ok(NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE deduplication_key='booking_cancelled:'||future::text),'normal return sends no cancellation');
 PERFORM public.local_m_error(format('SELECT public.rpc_staff_confirm_return(%L,%L,%L,''KOMTING'')',loan,staff,encode(sha256(convert_to('normal-return','UTF8')),'hex')),'LOAN_NOT_ACTIVE');
END $$;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT public.local_m_error($q$SELECT public.rpc_staff_start_maintenance((SELECT id FROM public.projectors WHERE asset_code='NORMAL-MAINT'),'11111111-1111-4111-8111-111111111112','Isolation guard reason',NULL,'isolation',0)$q$,'TRANSACTION_CONFLICT');
ROLLBACK;

DO $$ DECLARE b UUID;p UUID;staff UUID:='11111111-1111-4111-8111-111111111112';t TIMESTAMPTZ:=clock_timestamp();BEGIN
 b:=public.local_maintenance_booking('short-duration-window',NULL,true);SELECT projector_id INTO p FROM public.bookings WHERE id=b;
 UPDATE public.bookings SET booking_date=((t-interval '2 minutes') AT TIME ZONE 'Asia/Jakarta')::date,
  start_time=((t-interval '2 minutes') AT TIME ZONE 'Asia/Jakarta')::time,estimated_return_at=t-interval '1 second',
  pickup_window_start_at=t-interval '30 minutes',pickup_window_end_at=t+interval '10 minutes' WHERE id=b;
 PERFORM public.rpc_staff_start_maintenance(p,staff,'Short duration booking affected',NULL,'short',0);
 PERFORM public.local_m_ok((SELECT status='CANCELLED' FROM public.bookings WHERE id=b),'remaining pickup window is affected even after estimated return');
 PERFORM public.local_m_ok((SELECT count(*)=1 FROM public.audit_logs WHERE action='PROJECTOR_MAINTENANCE' AND after_data->>'loan_id'=(SELECT l.id::text FROM public.loans l JOIN public.bookings x ON x.id=l.booking_id WHERE x.booking_code='damaged-return')),'damaged return writes maintenance audit once');
END $$;
