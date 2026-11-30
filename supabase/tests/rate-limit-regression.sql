DO $$ BEGIN
 IF session_user<>'pinjam_mod14_local' OR current_setting('pinjam.local_regression',true) IS DISTINCT FROM 'isolated_028' THEN RAISE EXCEPTION 'Refusing nonlocal rate-limit test';END IF;
END $$;
CREATE FUNCTION public.local_rl_ok(v BOOLEAN,m TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN IF v IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'FAILED: %',m;END IF;END $$;
CREATE FUNCTION public.local_rl_error(s TEXT,expected TEXT) RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE s;EXCEPTION WHEN OTHERS THEN IF position(expected in SQLERRM)>0 THEN RETURN;END IF;RAISE;END;
 RAISE EXCEPTION 'Expected rejection %',expected;
END $$;
DO $$ DECLARE r JSONB;i INTEGER;deadline TIMESTAMPTZ;scope_name TEXT;lim INTEGER;BEGIN
 PERFORM public.local_rl_ok((SELECT jsonb_object_agg(scope,jsonb_build_array(request_limit,window_seconds))='{"login":[10,60],"onboarding":[5,600],"registration_upload":[5,600],"sensitive_mutation":[30,60],"qr":[60,60],"staff_email":[3,900],"worker":[6,60]}'::jsonb FROM public.rate_limit_policies),'approved policy values');
 FOR scope_name,lim IN SELECT scope,request_limit FROM public.rate_limit_policies LOOP
  FOR i IN 1..lim LOOP
   r:=public.rpc_consume_rate_limits(ARRAY[scope_name],repeat('a',64));
   PERFORM public.local_rl_ok((r->>'allowed')::BOOLEAN AND r->>'retry_after'='0','request within quota');
  END LOOP;
  SELECT window_ends_at INTO deadline FROM public.rate_limit_buckets WHERE scope=scope_name AND subject_hash=repeat('a',64);
  r:=public.rpc_consume_rate_limits(ARRAY[scope_name],repeat('a',64));
  PERFORM public.local_rl_ok(NOT (r->>'allowed')::BOOLEAN AND (r->>'retry_after')::INTEGER>0,'quota exceeded with valid delay');
  PERFORM public.local_rl_ok((SELECT request_count=lim AND window_ends_at=deadline FROM public.rate_limit_buckets WHERE scope=scope_name AND subject_hash=repeat('a',64)),'denial neither increments nor extends window');
 END LOOP;
 -- A different identity is unaffected by a saturated subject.
 r:=public.rpc_consume_rate_limits(ARRAY['login'],repeat('b',64));PERFORM public.local_rl_ok((r->>'allowed')::BOOLEAN,'isolated identity');
 UPDATE public.rate_limit_buckets SET window_started_at=clock_timestamp()-interval '2 minutes',window_ends_at=clock_timestamp()-interval '1 second' WHERE scope='login' AND subject_hash=repeat('a',64);
 r:=public.rpc_consume_rate_limits(ARRAY['login'],repeat('a',64));PERFORM public.local_rl_ok((r->>'allowed')::BOOLEAN,'expired window resets');
 PERFORM public.local_rl_ok((SELECT request_count=1 AND window_ends_at>clock_timestamp() FROM public.rate_limit_buckets WHERE scope='login' AND subject_hash=repeat('a',64)),'new window count and deadline');
 -- Both policies consume together, regardless of caller array order.
 FOR i IN 1..3 LOOP PERFORM public.rpc_consume_rate_limits(ARRAY['staff_email','sensitive_mutation'],repeat('c',64));END LOOP;
 r:=public.rpc_consume_rate_limits(ARRAY['sensitive_mutation','staff_email'],repeat('c',64));
 PERFORM public.local_rl_ok(NOT (r->>'allowed')::BOOLEAN,'overlapping policy denied');
 PERFORM public.local_rl_ok((SELECT bool_and(request_count=3) FROM public.rate_limit_buckets WHERE subject_hash=repeat('c',64)),'no partial increment when one policy is full');
 PERFORM public.local_rl_error($q$SELECT public.rpc_consume_rate_limits(ARRAY['login'],NULL)$q$,'INVALID_REQUEST');
 PERFORM public.local_rl_error($q$SELECT public.rpc_consume_rate_limits(ARRAY['login'],'198.51.100.1')$q$,'INVALID_REQUEST');
 PERFORM public.local_rl_error($q$SELECT public.rpc_consume_rate_limits(ARRAY['login','login'],repeat('d',64))$q$,'INVALID_REQUEST');
 PERFORM public.local_rl_error($q$SELECT public.rpc_consume_rate_limits(ARRAY['missing'],repeat('d',64))$q$,'UNAVAILABLE');
 PERFORM public.local_rl_error($q$SELECT public.rpc_consume_rate_limits(ARRAY['login','zz_missing'],repeat('d',64))$q$,'UNAVAILABLE');
 PERFORM public.local_rl_ok(NOT EXISTS(SELECT 1 FROM public.rate_limit_buckets WHERE subject_hash=repeat('d',64)),'failure after first scope insert rolls back all counters');
END $$;
DO $$ DECLARE role_name TEXT;t TEXT;BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['rate_limit_policies','rate_limit_buckets'] LOOP
   PERFORM public.local_rl_ok((SELECT relrowsecurity FROM pg_class WHERE oid=('public.'||t)::regclass),'RLS enabled');
   PERFORM public.local_rl_ok(NOT has_table_privilege(role_name,'public.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),'no direct table privileges including delete/truncate');
  END LOOP;
 END LOOP;
 PERFORM public.local_rl_ok((SELECT prosecdef AND proconfig @> ARRAY['search_path=""','lock_timeout=2s'] FROM pg_proc WHERE oid='public.rpc_consume_rate_limits(text[],text)'::regprocedure),'definer path and timeout');
 PERFORM public.local_rl_ok(NOT has_function_privilege('authenticated','public.rpc_consume_rate_limits(text[],text)','EXECUTE'),'client RPC denied');
 PERFORM public.local_rl_ok(NOT has_function_privilege('anon','public.rpc_consume_rate_limits(text[],text)','EXECUTE'),'anon RPC denied');
 PERFORM public.local_rl_ok(has_function_privilege('service_role','public.rpc_consume_rate_limits(text[],text)','EXECUTE'),'service RPC allowed');
END $$;
SET ROLE service_role;
SELECT public.rpc_consume_rate_limits(ARRAY['qr'],repeat('9',64));
RESET ROLE;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT public.local_rl_error($q$SELECT public.rpc_consume_rate_limits(ARRAY['login'],repeat('8',64))$q$,'UNAVAILABLE');
ROLLBACK;
-- Bounded cleanup deletes expired rows, never an active unrelated bucket.
INSERT INTO public.rate_limit_buckets VALUES('qr',repeat('7',64),1,clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');
SELECT public.rpc_consume_rate_limits(ARRAY['login'],repeat('6',64));
SELECT public.local_rl_ok(NOT EXISTS(SELECT 1 FROM public.rate_limit_buckets WHERE subject_hash=repeat('7',64)),'expired counter purged');
SELECT public.local_rl_ok((SELECT request_count=1 FROM public.rate_limit_buckets WHERE scope='qr' AND subject_hash=repeat('9',64)),'active counter preserved');
