-- Draft025: additive verified KOMTING registration; no existing profiles promoted.
BEGIN;
CREATE FUNCTION public.rpc_komting_registration_profile(p_auth UUID,p_name TEXT,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE e TEXT;u public.users%ROWTYPE;BEGIN
 IF p_auth IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 120
  OR p_name ~ '[[:cntrl:]]' OR p_request IS NULL OR length(p_request) NOT BETWEEN 1 AND 200 THEN
  RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_auth::text,25));
 SELECT lower(btrim(email)) INTO e FROM auth.users WHERE id=p_auth AND email_confirmed_at IS NOT NULL FOR SHARE;
 IF NOT FOUND OR e IS NULL OR e='' THEN RAISE EXCEPTION 'PINJAM_ERR:EMAIL_NOT_VERIFIED';END IF;
 -- Same email lock as STAFF reservation018; no takeover/link by email.
 PERFORM pg_advisory_xact_lock(hashtextextended(e,18));
 SELECT * INTO u FROM public.users WHERE auth_provider_user_id=p_auth::text FOR UPDATE;
 IF FOUND THEN
  IF u.role<>'KOMTING' OR lower(btrim(u.email))<>e THEN RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN';END IF;
  IF u.account_status NOT IN ('PENDING_VERIFICATION','ACTIVE') THEN RAISE EXCEPTION 'PINJAM_ERR:ACCOUNT_NOT_ACTIVE';END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.users WHERE lower(btrim(email))=e)
   OR EXISTS(SELECT 1 FROM public.staff_provisioning_operations WHERE email=e OR auth_user_id=p_auth) THEN
   RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN';END IF;
  INSERT INTO public.users(auth_provider_user_id,email,full_name,role,account_status)
   VALUES(p_auth::text,e,btrim(p_name),'KOMTING','PENDING_VERIFICATION') RETURNING * INTO u;
  INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,after_data,request_id)
   VALUES(u.id,'KOMTING','API','KOMTING_REGISTRATION_CREATED','USER',u.id::text,
    jsonb_build_object('role','KOMTING','account_status','PENDING_VERIFICATION'),p_request);
 END IF;
 RETURN to_jsonb(u);
END $$;
REVOKE ALL ON FUNCTION public.rpc_komting_registration_profile(UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_komting_registration_profile(UUID,TEXT,TEXT) TO service_role;
CREATE FUNCTION public.rpc_komting_registration_application(p_user UUID,p_student TEXT,p_class TEXT,p_photo TEXT,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE;c public.classes%ROWTYPE;a public.komting_applications%ROWTYPE;kind TEXT;BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:TRANSACTION_CONFLICT';END IF;
 IF p_student IS NULL OR btrim(p_student)='' OR p_class IS NULL OR btrim(p_class)='' OR p_photo IS NULL
  OR p_photo NOT LIKE 'applications/'||p_user::text||'/%' OR p_request IS NULL OR length(p_request) NOT BETWEEN 1 AND 200 OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 SELECT * INTO u FROM public.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND OR u.role<>'KOMTING' THEN RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN';END IF;
 IF u.account_status NOT IN ('ACTIVE','PENDING_VERIFICATION') THEN RAISE EXCEPTION 'PINJAM_ERR:ACCOUNT_NOT_ACTIVE';END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users au WHERE au.id::text=u.auth_provider_user_id AND lower(btrim(au.email))=lower(btrim(u.email)) AND au.email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'PINJAM_ERR:EMAIL_NOT_VERIFIED';END IF;
 IF EXISTS(SELECT 1 FROM public.komting_assignments WHERE user_id=u.id AND status='ACTIVE') THEN RAISE EXCEPTION 'PINJAM_ERR:STUDENT_ALREADY_HAS_ACTIVE_ASSIGNMENT';END IF;
 IF EXISTS(SELECT 1 FROM public.komting_applications WHERE user_id=u.id AND status IN ('PENDING_EMAIL_VERIFICATION','PENDING_VERIFICATION','PENDING_REVIEW','PENDING_REPLACEMENT_NOTICE')) THEN RAISE EXCEPTION 'PINJAM_ERR:APPLICATION_ALREADY_EXISTS';END IF;
 SELECT * INTO c FROM public.classes WHERE lower(btrim(name))=lower(btrim(p_class)) FOR SHARE;
 IF NOT FOUND OR c.status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_ERR:CLASS_NOT_ACTIVE';END IF;
 kind:=CASE WHEN EXISTS(SELECT 1 FROM public.komting_assignments WHERE lower(btrim(class_name))=lower(btrim(c.name)) AND status='ACTIVE') THEN 'REPLACEMENT' ELSE 'NEW' END;
 INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key,application_type,status)
 VALUES(u.id,btrim(p_student),btrim(p_class),p_photo,kind,'PENDING_VERIFICATION') RETURNING * INTO a;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,after_data,request_id)
 VALUES(u.id,'KOMTING','API','KOMTING_APPLICATION_SUBMITTED','KOMTING_APPLICATION',a.id::text,jsonb_build_object('class_name',a.class_name,'application_type',a.application_type,'status',a.status),p_request);
 INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
 VALUES('KOMTING_APPLICATION_SUBMITTED',u.email,jsonb_build_object('application_id',a.id,'class_name',a.class_name,'application_type',a.application_type),'komting-app-submitted:'||a.id::text);
 RETURN to_jsonb(a);
END $$;
REVOKE ALL ON FUNCTION public.rpc_komting_registration_application(UUID,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_komting_registration_application(UUID,TEXT,TEXT,TEXT,TEXT) TO service_role;
COMMIT;
