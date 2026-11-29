-- DRAFT024. Independent catalogs approved by user. No required relation or automatic rollover.
BEGIN;
-- Bound deployment waits; an error must abort this transaction, never retry automatically.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.komting_applications,public.komting_assignments IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.classes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),name TEXT NOT NULL CHECK(btrim(name)<>''),
 status TEXT NOT NULL CHECK(status IN ('ACTIVE','INACTIVE')),
 created_by UUID REFERENCES public.users(id),updated_by UUID REFERENCES public.users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX uq_classes_name ON public.classes(lower(btrim(name)));
-- Preserve existing snapshots exactly. Only populate the new catalog, never rewrite historical strings.
INSERT INTO public.classes(name,status)
 SELECT min(btrim(name)),'ACTIVE' FROM (SELECT class_name AS name FROM public.komting_assignments UNION ALL SELECT class_name FROM public.komting_applications) legacy GROUP BY lower(btrim(name));
CREATE TABLE public.academic_periods (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),code TEXT NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
 label TEXT NOT NULL CHECK(length(btrim(label)) BETWEEN 2 AND 120),starts_on DATE NOT NULL,ends_on DATE NOT NULL CHECK(ends_on>=starts_on),
 status TEXT NOT NULL CHECK(status IN ('ACTIVE','INACTIVE')),
 created_by UUID NOT NULL REFERENCES public.users(id),updated_by UUID NOT NULL REFERENCES public.users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX uq_academic_period_code ON public.academic_periods(lower(code));
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_periods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.classes,public.academic_periods FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.classes,public.academic_periods TO service_role;

CREATE FUNCTION public.rpc_admin_catalog(p_kind TEXT,p_id UUID,p_actor UUID,p_data JSONB,p_key TEXT,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE c public.classes%ROWTYPE; a public.academic_periods%ROWTYPE; payload JSONB; scope TEXT; replay JSONB;
 result JSONB; before_row JSONB; after_row JSONB; allowed TEXT[]; name TEXT; status TEXT; code TEXT; label TEXT;
 starts DATE; ends DATE; expected TIMESTAMPTZ; n TIMESTAMPTZ; record_id UUID; audit_id UUID; BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('classes','academic-periods') OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 allowed:=CASE WHEN p_kind='classes' THEN ARRAY['name','status'] ELSE ARRAY['code','label','starts_on','ends_on','status'] END;
 IF p_id IS NOT NULL THEN allowed:=array_append(allowed,'expected_updated_at');END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_data))<>cardinality(allowed) OR NOT(p_data ?& allowed)
  OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) k WHERE NOT(k=ANY(allowed))) THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 IF EXISTS(SELECT 1 FROM unnest(allowed) k WHERE jsonb_typeof(p_data->k) IS DISTINCT FROM 'string') THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 status:=p_data->>'status';IF status NOT IN ('ACTIVE','INACTIVE') THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 payload:=p_data;
 IF p_kind='classes' THEN
  name:=public.correction_trim(p_data->>'name');IF length(name) NOT BETWEEN 1 AND 120 OR (p_data->>'name') ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  payload:=jsonb_set(payload,'{name}',to_jsonb(name));
 ELSE
  code:=upper(public.correction_trim(p_data->>'code'));label:=public.correction_trim(p_data->>'label');
  IF code !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' OR length(label) NOT BETWEEN 2 AND 120 OR (p_data->>'label') ~ '[[:cntrl:]]'
    OR (p_data->>'starts_on') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (p_data->>'ends_on') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  starts:=(p_data->>'starts_on')::date;ends:=(p_data->>'ends_on')::date;
  IF ends<starts THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
  payload:=jsonb_set(jsonb_set(payload,'{code}',to_jsonb(code)),'{label}',to_jsonb(label));
 END IF;
 IF p_id IS NOT NULL THEN expected:=(p_data->>'expected_updated_at')::timestamptz;END IF;
 scope:='catalog:'||p_kind||':'||coalesce(p_id::text,'create');
 replay:=public.management_begin(p_actor,p_key,scope,payload,p_request);IF replay IS NOT NULL THEN RETURN replay;END IF;
 n:=clock_timestamp();
 IF p_kind='classes' THEN
  IF p_id IS NULL THEN
   INSERT INTO public.classes(name,status,created_by,updated_by) VALUES(name,status,p_actor,p_actor) RETURNING * INTO c;
  ELSE
   SELECT * INTO c FROM public.classes WHERE id=p_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:NOT_FOUND';END IF;
   IF c.updated_at IS DISTINCT FROM expected THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:STATE_CONFLICT';END IF;
   before_row:=to_jsonb(c)-ARRAY['created_by','updated_by'];
   IF lower(btrim(c.name))<>lower(btrim(name)) AND (
    EXISTS(SELECT 1 FROM public.komting_assignments WHERE lower(btrim(class_name))=lower(btrim(c.name))) OR
    EXISTS(SELECT 1 FROM public.komting_applications WHERE lower(btrim(class_name))=lower(btrim(c.name)))) THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:CLASS_IN_USE';END IF;
   IF status='INACTIVE' AND (
    EXISTS(SELECT 1 FROM public.komting_assignments WHERE lower(btrim(class_name))=lower(btrim(c.name)) AND komting_assignments.status='ACTIVE') OR
    EXISTS(SELECT 1 FROM public.komting_applications WHERE lower(btrim(class_name))=lower(btrim(c.name)) AND komting_applications.status IN ('PENDING_EMAIL_VERIFICATION','PENDING_VERIFICATION','PENDING_REVIEW','PENDING_REPLACEMENT_NOTICE'))) THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:CLASS_IN_USE';END IF;
   IF c.name=name AND c.status=status THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:NO_CHANGE';END IF;
   UPDATE public.classes SET name=payload->>'name',status=payload->>'status',updated_by=p_actor,updated_at=GREATEST(clock_timestamp(),c.updated_at+interval '1 microsecond') WHERE id=p_id RETURNING * INTO c;
  END IF;
  record_id:=c.id;after_row:=to_jsonb(c)-ARRAY['created_by','updated_by'];
 ELSE
  IF p_id IS NULL THEN
   INSERT INTO public.academic_periods(code,label,starts_on,ends_on,status,created_by,updated_by) VALUES(code,label,starts,ends,status,p_actor,p_actor) RETURNING * INTO a;
  ELSE
   SELECT * INTO a FROM public.academic_periods WHERE id=p_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:NOT_FOUND';END IF;
   IF a.updated_at IS DISTINCT FROM expected OR a.code<>code THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:STATE_CONFLICT';END IF;
   before_row:=to_jsonb(a)-ARRAY['created_by','updated_by'];
   IF a.label=label AND a.starts_on=starts AND a.ends_on=ends AND a.status=status THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:NO_CHANGE';END IF;
   UPDATE public.academic_periods SET label=payload->>'label',starts_on=starts,ends_on=ends,status=payload->>'status',updated_by=p_actor,updated_at=GREATEST(clock_timestamp(),a.updated_at+interval '1 microsecond') WHERE id=p_id RETURNING * INTO a;
  END IF;
  record_id:=a.id;after_row:=to_jsonb(a)-ARRAY['created_by','updated_by'];
 END IF;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,reason,request_id,created_at)
 VALUES(p_actor,'ADMIN','API',CASE WHEN p_kind='classes' THEN 'CLASS_MANAGED' ELSE 'ACADEMIC_PERIOD_MANAGED' END,CASE WHEN p_kind='classes' THEN 'CLASS' ELSE 'ACADEMIC_PERIOD' END,record_id::text,before_row,after_row,'Pengelolaan data master oleh ADMIN.',p_request,clock_timestamp()) RETURNING id INTO audit_id;
 result:=jsonb_build_object('record',after_row,'audit_log_id',audit_id);
 INSERT INTO public.idempotency_records(idempotency_key,actor_user_id,route_or_operation,request_hash,response_status,response_body,expires_at)
 VALUES(p_key,p_actor,scope,encode(sha256(convert_to(payload::text,'UTF8')),'hex'),200,result,clock_timestamp()+interval '24 hours');
 RETURN result;
 EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:DUPLICATE';
END $$;
REVOKE ALL ON FUNCTION public.rpc_admin_catalog(TEXT,UUID,UUID,JSONB,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_catalog(TEXT,UUID,UUID,JSONB,TEXT,TEXT) TO service_role;

CREATE FUNCTION public.guard_active_class_catalog() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.classes%ROWTYPE; BEGIN
 IF TG_TABLE_NAME='komting_assignments' THEN
  IF NEW.status<>'ACTIVE' OR (TG_OP='UPDATE' AND OLD.status='ACTIVE' AND OLD.class_name=NEW.class_name) THEN RETURN NEW;END IF;
 ELSE
  IF NEW.status IN ('REJECTED','WITHDRAWN') OR (TG_OP='UPDATE' AND OLD.class_name=NEW.class_name AND OLD.status=NEW.status) THEN RETURN NEW;END IF;
 END IF;
 SELECT * INTO c FROM public.classes WHERE lower(btrim(name))=lower(btrim(NEW.class_name)) FOR SHARE;
 IF NOT FOUND OR c.status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_ERR:CLASS_NOT_ACTIVE';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_active_class_catalog() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER class_catalog_application_guard BEFORE INSERT OR UPDATE OF class_name,status ON public.komting_applications FOR EACH ROW EXECUTE FUNCTION public.guard_active_class_catalog();
CREATE TRIGGER class_catalog_assignment_guard BEFORE INSERT OR UPDATE OF class_name,status ON public.komting_assignments FOR EACH ROW EXECUTE FUNCTION public.guard_active_class_catalog();
-- Submission shares the existing outbox consumer. Business row/audit/event commit together (PRD12.8).
CREATE FUNCTION public.rpc_komting_submit_application(p_user UUID,p_student TEXT,p_class TEXT,p_photo TEXT,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE u public.users%ROWTYPE;c public.classes%ROWTYPE;a public.komting_applications%ROWTYPE;kind TEXT;BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:TRANSACTION_CONFLICT';END IF;
 IF p_student IS NULL OR btrim(p_student)='' OR p_class IS NULL OR btrim(p_class)='' OR p_photo IS NULL
  OR p_photo NOT LIKE 'applications/'||p_user::text||'/%' OR p_request IS NULL OR length(p_request) NOT BETWEEN 1 AND 200 OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_MANAGEMENT:INVALID_REQUEST';END IF;
 SELECT * INTO u FROM public.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND OR u.role<>'KOMTING' THEN RAISE EXCEPTION 'PINJAM_ERR:FORBIDDEN';END IF;
 IF u.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_ERR:ACCOUNT_NOT_ACTIVE';END IF;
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
REVOKE ALL ON FUNCTION public.rpc_komting_submit_application(UUID,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_komting_submit_application(UUID,TEXT,TEXT,TEXT,TEXT) TO service_role;
COMMIT;
