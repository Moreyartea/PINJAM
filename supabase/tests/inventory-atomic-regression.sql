-- Executed only in the fresh cluster created by run-inventory-atomic-local.mjs.
DO $$ BEGIN
 IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_027' THEN RAISE EXCEPTION 'Refusing nonlocal inventory regression';END IF;
END $$;
CREATE FUNCTION public.local_i_ok(v BOOLEAN,m TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN IF v IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'FAILED: %',m;END IF;END $$;
CREATE FUNCTION public.local_i_error(s TEXT,expected TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE s;EXCEPTION WHEN OTHERS THEN IF position(expected in SQLERRM)>0 THEN RETURN;END IF;RAISE;END;
 RAISE EXCEPTION 'Expected rejection %',expected;
END $$;
INSERT INTO public.users(id,email,full_name,role,account_status) VALUES
 ('11111111-1111-4111-8111-111111111115','second-admin@local.invalid','Second admin','ADMIN','ACTIVE'),
 ('11111111-1111-4111-8111-111111111116','inactive-admin@local.invalid','Inactive admin','ADMIN','INACTIVE');
CREATE FUNCTION public.local_inventory_fault() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN
 IF current_setting('pinjam.inventory_fault',true)='on' THEN RAISE EXCEPTION 'INJECTED_INVENTORY_AUDIT_FAULT';END IF;RETURN NEW;
END $$;
CREATE TRIGGER inventory_audit_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_inventory_fault();
DO $$ DECLARE a UUID:='11111111-1111-4111-8111-111111111111';p UUID;r JSONB;n BIGINT;observations BIGINT;f TEXT;role_name TEXT;BEGIN
 r:=public.rpc_admin_create_projector(a,' INV-NORMAL ',' Inventory projector ',' Brand ',NULL,'create-normal');p:=(r->>'id')::UUID;
 PERFORM public.local_i_ok(r->>'asset_code'='INV-NORMAL' AND r->>'name'='Inventory projector' AND r->>'brand'='Brand' AND (r->'model')='null'::jsonb AND r->>'physical_status'='AVAILABLE' AND (r->>'is_active')::boolean,'create normalization and defaults');
 PERFORM public.local_i_ok((SELECT count(*)=1 FROM public.audit_logs WHERE entity_id=p::text AND action='PROJECTOR_CREATED' AND actor_user_id=a AND actor_role='ADMIN'),'one create audit');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_create_projector(%L,''inv-normal'',''Duplicate'',NULL,NULL,''duplicate'')',a),'uq_projectors_asset_code_lower');
 SELECT count(*) INTO observations FROM public.projector_physical_observations WHERE projector_id=p;
 r:=public.rpc_admin_update_projector(p,a,'{"name":" Renamed ","brand":null,"model":" Model "}','edit-normal');
 PERFORM public.local_i_ok(r->>'name'='Renamed' AND r->'brand'='null'::jsonb AND r->>'model'='Model','edit null and trim');
 PERFORM public.local_i_ok((SELECT before_data=jsonb_build_object('name','Inventory projector','brand','Brand','model',NULL) AND after_data=jsonb_build_object('name','Renamed','brand',NULL,'model','Model') FROM public.audit_logs WHERE entity_id=p::text AND action='PROJECTOR_UPDATED'),'accurate audit before and after');
 PERFORM public.local_i_ok((SELECT count(*)=observations FROM public.projector_physical_observations WHERE projector_id=p),'metadata edit does not create physical observation');
 PERFORM public.local_i_ok((SELECT physical_status='AVAILABLE' AND is_active AND asset_code='INV-NORMAL' FROM public.projectors WHERE id=p),'metadata edit preserves lifecycle state');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"physical_status":"BORROWED"}'',''bad-field'')',p,a),'INVALID_REQUEST');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"asset_code":"OTHER"}'',''bad-code'')',p,a),'INVALID_REQUEST');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"name":null}'',''bad-name'')',p,a),'INVALID_REQUEST');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"brand":42}'',''bad-brand'')',p,a),'INVALID_REQUEST');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{}'',''empty'')',p,a),'INVALID_REQUEST');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"name":"Name"}'',''missing'')','99999999-9999-4999-8999-999999999999',a),'PROJECTOR_NOT_FOUND');
 SELECT count(*) INTO n FROM public.audit_logs;
 SELECT count(*) INTO observations FROM public.projector_physical_observations;
 PERFORM set_config('pinjam.inventory_fault','on',true);
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_create_projector(%L,''INV-ROLLBACK'',''Rollback create'',NULL,NULL,''fault'')',a),'INJECTED_INVENTORY_AUDIT_FAULT');
 PERFORM public.local_i_ok(NOT EXISTS(SELECT 1 FROM public.projectors WHERE asset_code='INV-ROLLBACK'),'create audit failure rolls back projector');
 PERFORM public.local_i_ok((SELECT count(*)=observations FROM public.projector_physical_observations),'create audit failure rolls back physical observation row');
 PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"name":"Must rollback","brand":"Must rollback"}'',''fault'')',p,a),'INJECTED_INVENTORY_AUDIT_FAULT');
 PERFORM public.local_i_ok((SELECT name='Renamed' AND brand IS NULL AND model='Model' FROM public.projectors WHERE id=p),'edit audit failure rolls back every field');
 PERFORM public.local_i_ok((SELECT count(*)=n FROM public.audit_logs),'failed transactions append no audit');
 PERFORM set_config('pinjam.inventory_fault','off',true);
 FOREACH f IN ARRAY ARRAY['public.rpc_admin_create_projector(uuid,text,text,text,text,text)','public.rpc_admin_update_projector(uuid,uuid,jsonb,text)'] LOOP
  PERFORM public.local_i_ok((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=5s'] FROM pg_proc WHERE oid=f::regprocedure),'safe definer configuration');
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP PERFORM public.local_i_ok(NOT has_function_privilege(role_name,f,'EXECUTE'),'client role denied');END LOOP;
  PERFORM public.local_i_ok(has_function_privilege('service_role',f,'EXECUTE'),'service RPC allowed');
 END LOOP;
 FOREACH role_name IN ARRAY ARRAY['11111111-1111-4111-8111-111111111112','11111111-1111-4111-8111-111111111113','11111111-1111-4111-8111-111111111116'] LOOP
  PERFORM public.local_i_error(format('SELECT public.rpc_admin_create_projector(%L,''NOT-ALLOWED'',''Not allowed'',NULL,NULL,''denied'')',role_name),'FORBIDDEN');
  PERFORM public.local_i_error(format('SELECT public.rpc_admin_update_projector(%L,%L,''{"name":"Not allowed"}'',''denied'')',p,role_name),'FORBIDDEN');
 END LOOP;
 -- Existing borrowed/inactive units remain editable as metadata only.
 PERFORM public.rpc_admin_update_projector('22222222-2222-4222-8222-222222222221',a,'{"name":"Borrowed metadata edit"}','borrowed');
 PERFORM public.local_i_ok((SELECT physical_status='BORROWED' AND is_active FROM public.projectors WHERE id='22222222-2222-4222-8222-222222222221'),'borrowed state preserved');
END $$;
-- Actually execute as the PostgREST roles, rather than relying only on ACL metadata.
SET ROLE authenticated;
SELECT public.local_i_error($q$SELECT public.rpc_admin_create_projector('11111111-1111-4111-8111-111111111111','CLIENT-DENIED','Denied',NULL,NULL,'auth')$q$,'permission denied');
RESET ROLE;
SET ROLE service_role;
SELECT public.rpc_admin_create_projector('11111111-1111-4111-8111-111111111111','SERVICE-CREATE','Service-created',NULL,NULL,'service');
RESET ROLE;
