-- Draft028: approved TESTING operational quotas, PRD11/API23.10.
-- Shared counters only; no booking/loan/Auth/outbox business data is modified.
BEGIN;
CREATE TABLE public.rate_limit_policies(
 scope TEXT PRIMARY KEY,
 request_limit INTEGER NOT NULL CHECK(request_limit>0),
 window_seconds INTEGER NOT NULL CHECK(window_seconds>0)
);
INSERT INTO public.rate_limit_policies(scope,request_limit,window_seconds) VALUES
 ('login',10,60),('onboarding',5,600),('registration_upload',5,600),
 ('sensitive_mutation',30,60),('qr',60,60),('staff_email',3,900),('worker',6,60);
CREATE TABLE public.rate_limit_buckets(
 scope TEXT NOT NULL REFERENCES public.rate_limit_policies(scope),
 subject_hash TEXT NOT NULL CHECK(subject_hash ~ '^[a-f0-9]{64}$'),
 request_count INTEGER NOT NULL CHECK(request_count>=0),
 window_started_at TIMESTAMPTZ NOT NULL,
 window_ends_at TIMESTAMPTZ NOT NULL,
 PRIMARY KEY(scope,subject_hash),
 CHECK(window_ends_at>window_started_at)
);
CREATE INDEX rate_limit_buckets_expiry ON public.rate_limit_buckets(window_ends_at);
ALTER TABLE public.rate_limit_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limit_policies,public.rate_limit_buckets FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.rpc_consume_rate_limits(p_scopes TEXT[],p_subject_hash TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE scopes TEXT[];s TEXT;policy public.rate_limit_policies%ROWTYPE;
 bucket public.rate_limit_buckets%ROWTYPE;n TIMESTAMPTZ;retry INTEGER:=0;BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PINJAM_RATE_LIMIT:UNAVAILABLE' USING ERRCODE='40001';END IF;
 IF p_scopes IS NULL OR cardinality(p_scopes) NOT BETWEEN 1 AND 7
  OR (SELECT count(DISTINCT x) FROM unnest(p_scopes) x)<>cardinality(p_scopes)
  OR p_subject_hash IS NULL OR p_subject_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'PINJAM_RATE_LIMIT:INVALID_REQUEST';END IF;
 SELECT array_agg(x ORDER BY x) INTO scopes FROM unnest(p_scopes) x;
 -- Same global lock order for every request, including overlapping policies.
 FOREACH s IN ARRAY scopes LOOP
  SELECT * INTO policy FROM public.rate_limit_policies WHERE scope=s FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PINJAM_RATE_LIMIT:UNAVAILABLE';END IF;
  n:=clock_timestamp();
  -- UPSERT locks the existing row as well: TTL cleanup cannot delete it
  -- between a conflicting insert and the subsequent explicit row lock.
  INSERT INTO public.rate_limit_buckets(scope,subject_hash,request_count,window_started_at,window_ends_at)
   VALUES(s,p_subject_hash,0,n,n+make_interval(secs=>policy.window_seconds)) ON CONFLICT(scope,subject_hash) DO UPDATE SET scope=EXCLUDED.scope;
  PERFORM 1 FROM public.rate_limit_buckets WHERE scope=s AND subject_hash=p_subject_hash FOR UPDATE;
 END LOOP;
 -- Actual time AFTER all locks; a window may expire while a request waits.
 n:=clock_timestamp();
 FOREACH s IN ARRAY scopes LOOP
  SELECT * INTO policy FROM public.rate_limit_policies WHERE scope=s;
  SELECT * INTO bucket FROM public.rate_limit_buckets WHERE scope=s AND subject_hash=p_subject_hash;
  IF bucket.window_ends_at<=n THEN
   UPDATE public.rate_limit_buckets SET request_count=0,window_started_at=n,
    window_ends_at=n+make_interval(secs=>policy.window_seconds) WHERE scope=s AND subject_hash=p_subject_hash RETURNING * INTO bucket;
  END IF;
  IF bucket.request_count>=policy.request_limit THEN
   retry:=greatest(retry,ceil(extract(epoch FROM bucket.window_ends_at-n))::INTEGER);
  END IF;
 END LOOP;
 IF retry=0 THEN
  UPDATE public.rate_limit_buckets SET request_count=request_count+1 WHERE scope=ANY(scopes) AND subject_hash=p_subject_hash;
 END IF;
 -- Bounded TTL cleanup AFTER our own locks. SKIP LOCKED never waits for
 -- another request's counters. No scheduler or privileged table DML is needed.
 WITH expired AS (
  SELECT b.scope,b.subject_hash FROM public.rate_limit_buckets b WHERE b.window_ends_at<=n
   ORDER BY b.window_ends_at,b.scope,b.subject_hash LIMIT 32 FOR UPDATE SKIP LOCKED
 ) DELETE FROM public.rate_limit_buckets b USING expired e WHERE b.scope=e.scope AND b.subject_hash=e.subject_hash;
 RETURN jsonb_build_object('allowed',retry=0,'retry_after',retry);
END $$;
REVOKE ALL ON FUNCTION public.rpc_consume_rate_limits(TEXT[],TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rpc_consume_rate_limits(TEXT[],TEXT) TO service_role;
COMMIT;
