-- Private fresh cluster only. Real schema, triggers, privileges and RPCs.
DO $$ BEGIN IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true)<>'isolated_020' THEN RAISE EXCEPTION 'Wrong test cluster'; END IF; END $$;
CREATE TABLE public.local_late_cases(label TEXT PRIMARY KEY,booking_id UUID NOT NULL);
CREATE FUNCTION public.local_late_fixture(label TEXT,expired BOOLEAN DEFAULT true,b_status TEXT DEFAULT 'CONFIRMED') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE u UUID:=gen_random_uuid(); p UUID:=gen_random_uuid(); b UUID:=gen_random_uuid(); n TIMESTAMPTZ:=clock_timestamp();
 day DATE:=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
 INSERT INTO public.users(id,email,full_name,role,account_status) VALUES(u,label||'@local.invalid',label,'KOMTING','ACTIVE');
 INSERT INTO public.komting_assignments(user_id,class_name,status,started_at) VALUES(u,'LOCAL-'||label,'ACTIVE',n-interval '1 hour');
 INSERT INTO public.projectors(id,asset_code,name,physical_status) VALUES(p,'LOCAL-'||label,label,'AVAILABLE');
 INSERT INTO public.bookings(id,booking_code,komting_id,projector_id,booking_date,start_time,start_at,estimated_return_at,status,operating_hours_snapshot,pickup_window_start_at,pickup_window_end_at)
 VALUES(b,'LOCAL-'||label,u,p,day,((n-interval '30 minutes') AT TIME ZONE 'Asia/Jakarta')::time,n-interval '30 minutes',
 LEAST(n+interval '1 hour',(day+time '23:59:00') AT TIME ZONE 'Asia/Jakarta'),b_status,'{"closes_at":"23:59:59","timezone":"Asia/Jakarta"}',n-interval '45 minutes',CASE WHEN expired THEN n-interval '1 minute' ELSE n+interval '15 minutes' END);
 INSERT INTO public.qr_tokens(booking_id,token_hash,scope,expires_at,created_at)
 SELECT b,encode(sha256(convert_to(label,'UTF8')),'hex'),'PICKUP_AND_RETURN',pickup_window_end_at,n-interval '1 hour' FROM public.bookings WHERE id=b;
 INSERT INTO public.local_late_cases VALUES(label,b);RETURN b;
END $$;
REVOKE ALL ON FUNCTION public.local_late_fixture(TEXT,BOOLEAN,TEXT) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.local_late_call(label TEXT,key TEXT DEFAULT 'late_test_0001',actor UUID DEFAULT '11111111-1111-4111-8111-111111111111') RETURNS JSONB LANGUAGE sql AS $$
 SELECT public.rpc_admin_late_pickup((SELECT booking_id FROM public.local_late_cases WHERE local_late_cases.label=$1),actor,
 encode(sha256(convert_to(label,'UTF8')),'hex'),'Alasan pengujian pickup terlambat.',true,'KOMTING',NULL,'Catatan uji',key,'req_local_late'); $$;
REVOKE ALL ON FUNCTION public.local_late_call(TEXT,TEXT,UUID) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.local_late_assert(ok BOOLEAN,label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',label; END IF; END $$;
CREATE FUNCTION public.local_late_error(label TEXT,code TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN
 BEGIN PERFORM public.local_late_call(label);EXCEPTION WHEN raise_exception THEN IF SQLERRM='PINJAM_LATE:'||code THEN RETURN;END IF;RAISE;END;
 RAISE EXCEPTION 'Expected %',code;
END $$;

DO $$ DECLARE b UUID; before_counts JSONB; after_counts JSONB; r JSONB; rep JSONB; role_name TEXT; priv TEXT; loan UUID; seq BIGINT;
BEGIN
 b:=public.local_late_fixture('positive_confirmed');
 SELECT jsonb_build_array((SELECT count(*) FROM public.loans),(SELECT count(*) FROM public.audit_logs),(SELECT count(*) FROM public.idempotency_records)) INTO before_counts;
 r:=public.rpc_admin_late_pickup_preview(b,'11111111-1111-4111-8111-111111111111',encode(sha256(convert_to('positive_confirmed','UTF8')),'hex'));
 PERFORM public.local_late_assert(r->>'eligible'='true','preview eligible');
 SELECT jsonb_build_array((SELECT count(*) FROM public.loans),(SELECT count(*) FROM public.audit_logs),(SELECT count(*) FROM public.idempotency_records)) INTO after_counts;
 PERFORM public.local_late_assert(before_counts=after_counts,'preview no mutations');
 r:=public.local_late_call('positive_confirmed');rep:=public.local_late_call('positive_confirmed');
 PERFORM public.local_late_assert(r=rep,'identical atomic replay');
 loan:=(r->'loan'->>'id')::UUID;
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.loans WHERE booking_id=b),'one loan');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.late_pickup_authorizations WHERE booking_id=b AND loan_id=loan),'bound consumed authorization');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.email_outbox WHERE deduplication_key='loan_started:'||loan::text),'one outbox');
 PERFORM public.local_late_assert((SELECT count(*)=2 FROM public.audit_logs WHERE entity_id IN(b::text,loan::text)),'two audits once');
 PERFORM public.local_late_assert((SELECT pickup_used_at>expires_at AND loan_id=loan FROM public.qr_tokens WHERE booking_id=b),'expired QR consumed without modifying expiry');
 PERFORM public.local_late_assert((SELECT response_body::text NOT LIKE '%qr_hash%' AND response_body::text NOT LIKE '%qr_payload%' FROM public.idempotency_records WHERE route_or_operation='POST /api/v1/admin/bookings/'||b::text||'/late-pickup'),'cache contains no credential');
 -- Original QR is valid for real return after pickup expiry.
 r:=public.rpc_staff_confirm_return(loan,'11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('positive_confirmed','UTF8')),'hex'),'KOMTING');
 PERFORM public.local_late_assert((SELECT status='RETURNED' FROM public.loans WHERE id=loan),'same expired QR returns loan');
 PERFORM public.local_late_assert((SELECT return_used_at>expires_at FROM public.qr_tokens WHERE booking_id=b),'return after expiry');
 -- Replay precedes live status checks; cache does not authorize a second handover.
 PERFORM public.local_late_assert(public.local_late_call('positive_confirmed')=rep,'replay after actual return');
 BEGIN
  PERFORM public.rpc_admin_late_pickup(b,'11111111-1111-4111-8111-111111111111',encode(sha256(convert_to('positive_confirmed','UTF8')),'hex'),'Different reason for identical key.',true,'KOMTING',NULL,'Catatan uji','late_test_0001','req_other');
  RAISE EXCEPTION 'Changed key payload accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_LATE:IDEMPOTENCY_KEY_REUSED' THEN RAISE;END IF;END;
 UPDATE public.idempotency_records SET expires_at=clock_timestamp()-interval '1 second',created_at=clock_timestamp()-interval '2 days' WHERE route_or_operation='POST /api/v1/admin/bookings/'||b::text||'/late-pickup';
 PERFORM public.local_late_error('positive_confirmed','IDEMPOTENCY_KEY_EXPIRED');
 b:=public.local_late_fixture('staff_denied');
 BEGIN PERFORM public.local_late_call('staff_denied','staff_denied_01','11111111-1111-4111-8111-111111111112');RAISE EXCEPTION 'STAFF allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_LATE:FORBIDDEN' THEN RAISE;END IF;END;
 -- Revoke after authorized pickup: return is still denied, no implicit revival.
 b:=public.local_late_fixture('revoked_return');r:=public.local_late_call('revoked_return');loan:=(r->'loan'->>'id')::UUID;
 UPDATE public.qr_tokens SET revoked_at=clock_timestamp() WHERE booking_id=b;
 BEGIN
  PERFORM public.rpc_staff_confirm_return(loan,'11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('revoked_return','UTF8')),'hex'),'KOMTING');
  RAISE EXCEPTION 'Revoked return allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_ERR:QR_EXPIRED' THEN RAISE;END IF;END;
 PERFORM public.local_late_assert((SELECT status='ACTIVE' FROM public.loans WHERE id=loan),'revoked return leaves loan active');
 -- Normal, unexpired pickup remains available; same original QR supports damaged return after expiry.
 b:=public.local_late_fixture('normal_damaged_return',false);
 BEGIN
  PERFORM public.rpc_staff_confirm_pickup(b,'11111111-1111-4111-8111-111111111112',NULL,'KOMTING');
  RAISE EXCEPTION 'NULL QR hash accepted by normal pickup';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PINJAM_ERR:QR_PAYLOAD_MISMATCH' THEN RAISE; END IF; END;
 r:=public.rpc_staff_confirm_pickup(b,'11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('normal_damaged_return','UTF8')),'hex'),'KOMTING');
 loan:=(r->'loan'->>'id')::UUID;
 SELECT lifecycle_seq INTO seq FROM public.loans WHERE id=loan;
 UPDATE public.qr_tokens SET expires_at=clock_timestamp() WHERE booking_id=b;
 r:=public.rpc_staff_confirm_return(loan,'11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('normal_damaged_return','UTF8')),'hex'),'REPRESENTATIVE','Local return representative','DAMAGED','COMPLETE','MAINTENANCE','Local damage test.','local/evidence.jpg',10000,'Manual damage fine.','req_normal_damage');
 PERFORM public.local_late_assert((SELECT status='RETURNED' AND lifecycle_seq>seq FROM public.loans WHERE id=loan),'normal return advances lifecycle');
 PERFORM public.local_late_assert((SELECT p.physical_status='MAINTENANCE' FROM public.projectors p JOIN public.bookings x ON x.projector_id=p.id WHERE x.id=b),'damaged return maintenance');
 PERFORM public.local_late_assert((SELECT fine_type='DAMAGE' AND amount=10000 AND status='PENDING' FROM public.loan_fines WHERE loan_id=loan),'manual damage fine unchanged');
 PERFORM public.local_late_assert((SELECT count(*)=1 FROM public.maintenance_records WHERE projector_id=(SELECT projector_id FROM public.bookings WHERE id=b) AND status='IN_PROGRESS'),'one maintenance record');
 PERFORM public.local_late_assert((SELECT return_used_at>expires_at FROM public.qr_tokens WHERE booking_id=b),'normal original QR return after pickup expiry');
 PERFORM public.local_late_assert(NOT EXISTS(SELECT 1 FROM public.late_pickup_authorizations WHERE booking_id=b),'normal flow creates no late authorization');
 -- expired booking remains historical EXPIRED in audit; direct final FULFILLED transition.
 b:=public.local_late_fixture('positive_expired',true,'EXPIRED');PERFORM public.local_late_call('positive_expired');
 PERFORM public.local_late_assert((SELECT before_data->>'status'='EXPIRED' FROM public.audit_logs WHERE entity_id=b::text AND action='LATE_PICKUP_AUTHORIZED'),'expired history preserved');
 b:=public.local_late_fixture('not_late',false);PERFORM public.local_late_error('not_late','LATE_PICKUP_NOT_ELIGIBLE');
 b:=public.local_late_fixture('revoked');UPDATE public.qr_tokens SET revoked_at=clock_timestamp() WHERE booking_id=b;PERFORM public.local_late_error('revoked','QR_EXPIRED');
 b:=public.local_late_fixture('cancelled');UPDATE public.bookings SET status='CANCELLED',cancelled_at=clock_timestamp(),cancel_reason='explicit' WHERE id=b;PERFORM public.local_late_error('cancelled','LATE_PICKUP_NOT_ELIGIBLE');
 b:=public.local_late_fixture('inactive_assignment');UPDATE public.komting_assignments SET status='INACTIVE',ended_at=clock_timestamp(),ended_by='11111111-1111-4111-8111-111111111111' WHERE user_id=(SELECT komting_id FROM public.bookings WHERE id=b);PERFORM public.local_late_error('inactive_assignment','KOMTING_ASSIGNMENT_REQUIRED');
 b:=public.local_late_fixture('inactive_user');UPDATE public.users SET account_status='INACTIVE' WHERE id=(SELECT komting_id FROM public.bookings WHERE id=b);PERFORM public.local_late_error('inactive_user','ACCOUNT_NOT_ACTIVE');
 b:=public.local_late_fixture('closed');UPDATE public.bookings SET estimated_return_at=clock_timestamp()-interval '1 second' WHERE id=b;PERFORM public.local_late_error('closed','LATE_PICKUP_WINDOW_CLOSED');
 b:=public.local_late_fixture('wrong_day');UPDATE public.bookings SET booking_date=booking_date-1,estimated_return_at=estimated_return_at-interval '1 day' WHERE id=b;PERFORM public.local_late_error('wrong_day','LATE_PICKUP_NOT_ELIGIBLE');
 b:=public.local_late_fixture('unit_unavailable');UPDATE public.projectors SET physical_status='INACTIVE',is_active=false WHERE id=(SELECT projector_id FROM public.bookings WHERE id=b);PERFORM public.local_late_error('unit_unavailable','PROJECTOR_NOT_AVAILABLE');
 b:=public.local_late_fixture('malformed_snapshot');UPDATE public.bookings SET operating_hours_snapshot='{}' WHERE id=b;PERFORM public.local_late_error('malformed_snapshot','LATE_PICKUP_NOT_ELIGIBLE');
 -- An expired token cannot be consumed merely by forged field updates without authorization.
 b:=public.local_late_fixture('forged');
 BEGIN
  UPDATE public.qr_tokens SET pickup_used_at=clock_timestamp(),loan_id=gen_random_uuid() WHERE booking_id=b;
  RAISE EXCEPTION 'Forged pickup accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH priv IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
   PERFORM public.local_late_assert(NOT has_table_privilege(role_name,'public.late_pickup_authorizations',priv),'new table least privilege');
  END LOOP;
 END LOOP;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  PERFORM public.local_late_assert(NOT has_table_privilege(role_name,'public.late_pickup_authorizations','SELECT'),'no client SELECT');
  PERFORM public.local_late_assert(NOT has_function_privilege(role_name,'public.rpc_admin_late_pickup(uuid,uuid,text,text,boolean,text,text,text,text,text)','EXECUTE'),'client execute denied');
 END LOOP;
 PERFORM public.local_late_assert((SELECT relrowsecurity FROM pg_class WHERE oid='public.late_pickup_authorizations'::regclass),'RLS enabled');
 PERFORM public.local_late_assert(NOT has_function_privilege('service_role','public.late_pickup_state(uuid,text)','EXECUTE'),'private helper not exposed');
 -- Full security matrix for the changed public entry points, not only confirmation.
 FOREACH priv IN ARRAY ARRAY[
  'public.rpc_admin_transaction_correction_context(uuid,uuid)',
  'public.rpc_admin_correct_transaction(uuid,uuid,jsonb,text,text)',
  'public.rpc_admin_late_pickup_preview(uuid,uuid,text)',
  'public.rpc_komting_late_qr_presentation(uuid,uuid)',
  'public.rpc_admin_late_pickup(uuid,uuid,text,text,boolean,text,text,text,text,text)',
  'public.rpc_staff_confirm_pickup(uuid,uuid,text,text,text,text,text)',
  'public.rpc_staff_confirm_return(uuid,uuid,text,text,text,text,text,text,text,text,numeric,text,text)',
  'public.rpc_komting_create_booking(uuid,uuid,date,time without time zone,timestamptz,jsonb,timestamptz,timestamptz,text,timestamptz,text)'
 ] LOOP
  PERFORM public.local_late_assert((SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid=priv::regprocedure),'definer pinned search_path: '||priv);
  PERFORM public.local_late_assert(has_function_privilege('service_role',priv,'EXECUTE'),'service execute: '||priv);
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
   PERFORM public.local_late_assert(NOT has_function_privilege(role_name,priv,'EXECUTE'),'client denied: '||priv);
  END LOOP;
 END LOOP;
 BEGIN UPDATE public.late_pickup_authorizations SET reason='Overwrite history'; RAISE EXCEPTION 'Authorization update allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.late_pickup_authorizations; RAISE EXCEPTION 'Authorization delete allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;

END $$;
-- Separate committed statement: deferred INSERT triggers must finish before testing TRUNCATE guard.
DO $$ BEGIN
 BEGIN TRUNCATE public.late_pickup_authorizations; RAISE EXCEPTION 'Authorization truncate allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Fixtures for forced two-session interleavings and rollback injection in Node runner.
SELECT public.local_late_fixture('race_same');
SELECT public.local_late_fixture('service_role_rpc');
SELECT public.local_late_fixture('race_distinct');
SELECT public.local_late_fixture('race_normal');
SELECT public.local_late_fixture('concurrent_normal',false);
SELECT public.local_late_fixture('expiry_late_first');
SELECT public.local_late_fixture('race_booking_other',true,'EXPIRED');
SELECT public.local_late_fixture('race_assignment');
SELECT public.local_late_fixture('race_expiry_job');
SELECT public.local_late_fixture('rollback_audit');
SELECT public.local_late_fixture('rollback_outbox');
SELECT public.local_late_fixture('rollback_cache');
SELECT public.local_late_fixture('queue_deadline');
SELECT public.local_late_fixture('race_new_booking',true,'EXPIRED');
SELECT public.local_late_fixture('race_cancel');
SELECT public.local_late_fixture('normal_actor_inactive',false);
SELECT 'PASS_LATE_SQL_CORE';
