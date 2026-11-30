-- Draft027: FR-008 inventory writes + FR-024 audit in the same transaction.
-- Requires baseline001-024; independent of registration025 and maintenance026.
-- Existing tables, RLS, lifecycle rules and migration files are unchanged.
BEGIN;
CREATE FUNCTION public.rpc_admin_create_projector(
 p_actor UUID,p_asset_code TEXT,p_name TEXT,p_brand TEXT,p_model TEXT,p_request TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE a public.users%ROWTYPE;p public.projectors%ROWTYPE;
 asset TEXT:=public.correction_trim(p_asset_code);name TEXT:=public.correction_trim(p_name);BEGIN
 SELECT * INTO a FROM public.users WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR a.role<>'ADMIN' OR a.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_INVENTORY:FORBIDDEN';END IF;
 IF coalesce(length(asset),0) NOT BETWEEN 1 AND 64 OR coalesce(length(name),0) NOT BETWEEN 1 AND 150
   OR p_request IS NULL OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_INVENTORY:INVALID_REQUEST';END IF;
 INSERT INTO public.projectors(asset_code,name,brand,model,physical_status,is_active)
 VALUES(asset,name,nullif(public.correction_trim(p_brand),''),nullif(public.correction_trim(p_model),''),'AVAILABLE',true) RETURNING * INTO p;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,after_data,request_id,created_at)
 VALUES(a.id,'ADMIN','API','PROJECTOR_CREATED','PROJECTOR',p.id::text,
   jsonb_build_object('asset_code',p.asset_code,'name',p.name,'brand',p.brand,'model',p.model,'physical_status',p.physical_status,'is_active',p.is_active),p_request,clock_timestamp());
 RETURN to_jsonb(p);
END $$;
REVOKE ALL ON FUNCTION public.rpc_admin_create_projector(UUID,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_projector(UUID,TEXT,TEXT,TEXT,TEXT,TEXT) TO service_role;

CREATE FUNCTION public.rpc_admin_update_projector(p_projector UUID,p_actor UUID,p_patch JSONB,p_request TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='5s' AS $$
DECLARE a public.users%ROWTYPE;p public.projectors%ROWTYPE;before_row JSONB;k TEXT;BEGIN
 SELECT * INTO a FROM public.users WHERE id=p_actor FOR SHARE;
 IF NOT FOUND OR a.role<>'ADMIN' OR a.account_status<>'ACTIVE' THEN RAISE EXCEPTION 'PINJAM_INVENTORY:FORBIDDEN';END IF;
 IF p_projector IS NULL OR jsonb_typeof(p_patch) IS DISTINCT FROM 'object'
   OR p_request IS NULL OR btrim(p_request)='' THEN RAISE EXCEPTION 'PINJAM_INVENTORY:INVALID_REQUEST';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch)) NOT BETWEEN 1 AND 3
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_patch) field WHERE field NOT IN ('name','brand','model')) THEN RAISE EXCEPTION 'PINJAM_INVENTORY:INVALID_REQUEST';END IF;
 IF p_patch ? 'name' THEN
  IF jsonb_typeof(p_patch->'name') IS DISTINCT FROM 'string'
    OR coalesce(length(public.correction_trim(p_patch->>'name')),0) NOT BETWEEN 1 AND 150 THEN RAISE EXCEPTION 'PINJAM_INVENTORY:INVALID_REQUEST';END IF;
 END IF;
 FOREACH k IN ARRAY ARRAY['brand','model'] LOOP
  IF p_patch ? k AND jsonb_typeof(p_patch->k) NOT IN ('string','null') THEN RAISE EXCEPTION 'PINJAM_INVENTORY:INVALID_REQUEST';END IF;
 END LOOP;
 -- Re-read authoritative values under the row lock. Concurrent PATCH requests
 -- retain each other's untouched fields; audit.before_data is not a stale REST read.
 SELECT * INTO p FROM public.projectors WHERE id=p_projector FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_ERR:PROJECTOR_NOT_FOUND';END IF;
 before_row:=jsonb_build_object('name',p.name,'brand',p.brand,'model',p.model);
 UPDATE public.projectors SET
  name=CASE WHEN p_patch ? 'name' THEN public.correction_trim(p_patch->>'name') ELSE p.name END,
  brand=CASE WHEN p_patch ? 'brand' THEN nullif(public.correction_trim(p_patch->>'brand'),'') ELSE p.brand END,
  model=CASE WHEN p_patch ? 'model' THEN nullif(public.correction_trim(p_patch->>'model'),'') ELSE p.model END
 WHERE id=p.id RETURNING * INTO p;
 INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,before_data,after_data,request_id,created_at)
 VALUES(a.id,'ADMIN','API','PROJECTOR_UPDATED','PROJECTOR',p.id::text,before_row,
   jsonb_build_object('name',p.name,'brand',p.brand,'model',p.model),p_request,clock_timestamp());
 RETURN to_jsonb(p);
END $$;
REVOKE ALL ON FUNCTION public.rpc_admin_update_projector(UUID,UUID,JSONB,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_update_projector(UUID,UUID,JSONB,TEXT) TO service_role;
COMMIT;
