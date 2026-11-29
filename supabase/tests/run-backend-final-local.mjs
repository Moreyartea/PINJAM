// Fresh local PostgreSQL cluster ONLY. Never accepts a database URL or live env.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, spawn } from "node:child_process";
if (process.argv.length !== 2) throw Error("Local runner accepts no database/CLI arguments");
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dirs = [
  process.env.PINJAM_LOCAL_PG_BIN,
  "/opt/homebrew/opt/postgresql@18/bin",
  "/opt/homebrew/opt/postgresql@17/bin",
  "/opt/homebrew/opt/postgresql@16/bin",
  "/Applications/Postgres.app/Contents/Versions/latest/bin",
  "/usr/lib/postgresql/17/bin",
  "/usr/lib/postgresql/16/bin",
  ...(process.env.PATH ?? "").split(path.delimiter),
].filter(Boolean);
const bin = dirs.find(
  (d) =>
    path.isAbsolute(d) &&
    ["postgres", "initdb", "pg_ctl", "psql"].every((n) => fs.existsSync(path.join(d, n)))
);
if (!bin) {
  console.log(
    "NOT TESTED: full local PostgreSQL server not installed. No database connection attempted."
  );
  process.exit(77);
}
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm024-")),
  data = path.join(work, "data"),
  socket = path.join(work, "socket");
fs.mkdirSync(socket, { mode: 0o700 });
const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" };
const args = [
  "-X",
  "-w",
  "-h",
  socket,
  "-p",
  "55439",
  "-U",
  "pinjam_mod14_local",
  "-d",
  "postgres",
  "-v",
  "ON_ERROR_STOP=1",
  "-qAt",
];
const prefix = "SET pinjam.local_regression='isolated_024';\n";
function run(name, argv, input) {
  const r = spawnSync(path.join(bin, name), argv, { env, input, encoding: "utf8", timeout: 30000 });
  if (r.error || r.status !== 0) throw Error(`${name}: ${r.error?.message ?? r.stderr}`);
  return r.stdout;
}
const sql = (s) => run("psql", args, prefix + s);
function asyncSql(s) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(bin, "psql"), args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "",
      err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(Error("Local SQL timeout"));
    }, 20000);
    child.stdout.on("data", (b) => {
      out += b;
    });
    child.stderr.on("data", (b) => {
      err += b;
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
    child.stdin.end(prefix + s);
  });
}
let started = false;
try {
  run("initdb", [
    "-D",
    data,
    "--auth=trust",
    "--no-locale",
    "-E",
    "UTF8",
    "-U",
    "pinjam_mod14_local",
  ]);
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    path.join(work, "postgres.log"),
    "-o",
    `-c listen_addresses='' -c unix_socket_directories='${socket}' -p 55439`,
    "-w",
    "-t",
    "10",
    "start",
  ]);
  started = true;
  sql(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;GRANT USAGE ON SCHEMA auth TO authenticated;"
  );

  const files = fs
    .readdirSync(path.join(repo, "supabase/migrations"))
    .filter((f) => /^202611260000\d{2}_.*\.sql$/.test(f) && Number(f.slice(12, 14)) <= 24)
    .sort();
  if (files.length !== 24 || files.some((f, i) => Number(f.slice(12, 14)) !== i + 1))
    throw Error("Expected001–024");
  for (const f of files.slice(0, 18))
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
  const core = fs.readFileSync(
    path.join(repo, "supabase/tests/admin-corrections-regression.sql"),
    "utf8"
  );
  sql(
    "SET pinjam.local_regression='isolated_019';" +
      core.slice(0, core.indexOf("CREATE FUNCTION pg_temp.assert_true"))
  );
  sql(
    "UPDATE public.users SET auth_provider_user_id=id::text WHERE role='STAFF'; INSERT INTO public.komting_assignments(user_id,class_name,status,started_at) VALUES('11111111-1111-4111-8111-111111111113','IF-LEGACY','ACTIVE',clock_timestamp());"
  );
  sql(`BEGIN;
    INSERT INTO public.komting_assignments(user_id,class_name,status,started_at,ended_at,ended_by,end_reason)
      VALUES('11111111-1111-4111-8111-111111111114',' if-legacy ','INACTIVE','2026-01-01T00:00Z','2026-02-01T00:00Z','11111111-1111-4111-8111-111111111111','Historical end.');
    INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key,status,rejection_reason,reviewed_by,reviewed_at)
      VALUES('11111111-1111-4111-8111-111111111114','OLD-STUDENT','if-legacy','offline/historical','REJECTED','Historical rejection.','11111111-1111-4111-8111-111111111111',clock_timestamp());
    INSERT INTO public.qr_tokens(booking_id,loan_id,token_hash,scope,expires_at,pickup_used_at,return_used_at,created_at)
      VALUES('33333333-3333-4333-8333-333333333332','44444444-4444-4444-8444-444444444442',repeat('b',64),'PICKUP_AND_RETURN',clock_timestamp()+interval '1 hour','2026-11-28T02:00Z','2026-11-28T03:00Z','2026-11-28T01:00Z');
    INSERT INTO public.audit_logs(actor_user_id,actor_role,actor_source,action,entity_type,entity_id,request_id)
      VALUES('11111111-1111-4111-8111-111111111111','ADMIN','API','LOCAL_EXISTING_RECORD','LOCAL','existing','req_existing');
    INSERT INTO public.email_outbox(event_type,recipient,payload,deduplication_key)
      VALUES('BOOKING_CONFIRMED','never-sent@local.invalid','{"booking_code":"LOCAL-OLD"}','local-existing-event');
    INSERT INTO public.idempotency_records(idempotency_key,actor_user_id,route_or_operation,request_hash,response_status,response_body,expires_at)
      VALUES('existing_key_01','11111111-1111-4111-8111-111111111111','local-existing','local-hash',200,'{}',clock_timestamp()+interval '1 day');
    INSERT INTO public.staff_provisioning_operations(actor_user_id,idempotency_key,request_hash,email,full_name,user_id,auth_user_id,status,activated_at)
      VALUES('11111111-1111-4111-8111-111111111111','baseline_staff_01',repeat('c',64),'staff@local.invalid','Staff','11111111-1111-4111-8111-111111111112','11111111-1111-4111-8111-111111111112','ACTIVE',clock_timestamp());
    COMMIT;`);
  const oldTables = [
    "users",
    "komting_applications",
    "komting_assignments",
    "bookings",
    "loans",
    "projectors",
    "qr_tokens",
    "return_inspections",
    "maintenance_records",
    "audit_logs",
    "email_outbox",
    "idempotency_records",
    "staff_provisioning_operations",
    "loan_fines",
  ];
  const fingerprint = () =>
    sql(`SELECT jsonb_object_agg(tab,digest ORDER BY tab) FROM (
    SELECT tab,(xpath('/row/hash/text()',query_to_xml(format(
      'SELECT md5(coalesce(string_agg((to_jsonb(t)-ARRAY[%L,%L])::text, chr(10) ORDER BY to_jsonb(t)::text), %L)) hash FROM public.%I t',
      'staff_access_generation','staff_relogin_after','',tab),false,true,'')))[1]::text digest
    FROM unnest(ARRAY[${oldTables.map((t) => "'" + t + "'").join(",")}]) tab) x;`).trim();
  const schemaFingerprint = () =>
    sql(`SELECT md5(jsonb_build_array(
    (SELECT jsonb_agg(jsonb_build_array(oid,prosrc,proconfig,proacl,proowner,prosecdef) ORDER BY oid) FROM pg_proc WHERE pronamespace='public'::regnamespace),
    (SELECT jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relacl,c.relrowsecurity,a.attnum,a.attname,a.atttypid,a.attnotnull) ORDER BY c.oid,a.attnum) FROM pg_class c LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped WHERE c.relnamespace='public'::regnamespace),
    (SELECT jsonb_agg(jsonb_build_array(oid,pg_get_triggerdef(oid)) ORDER BY oid) FROM pg_trigger WHERE tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace))
  )::text);`).trim();
  const before = fingerprint();
  console.log("Local PostgreSQL: " + run("postgres", ["--version"]).trim());
  for (const f of files.slice(18)) {
    if (f.startsWith("20261126000023")) {
      // Hostile inherited defaults are local-only; drafts must explicitly remove them.
      sql(
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;"
      );
    }
    const migration = fs.readFileSync(path.join(repo, "supabase/migrations", f), "utf8");
    const oldSchema = schemaFingerprint();
    const failed = await asyncSql(
      migration.replace(
        /COMMIT;\s*$/,
        "DO $$ BEGIN RAISE EXCEPTION 'INJECTED_CLOSURE_DDL';END $$;COMMIT;"
      )
    );
    if (
      failed.code === 0 ||
      !failed.err.includes("INJECTED_CLOSURE_DDL") ||
      before !== fingerprint() ||
      oldSchema !== schemaFingerprint()
    )
      throw Error("Draft rollback failed " + f + ": " + failed.err);
    if (Number(f.slice(12, 14)) >= 23) {
      const relation = f.startsWith("20261126000023") ? "users" : "komting_applications";
      const pair = await overlap(
        `LOCK TABLE public.${relation} IN ROW EXCLUSIVE MODE;`,
        migration,
        "",
        true,
        6.3
      );
      if (
        pair[0].code !== 0 ||
        pair[1].code === 0 ||
        !pair[1].err.includes("lock timeout") ||
        oldSchema !== schemaFingerprint() ||
        before !== fingerprint()
      )
        throw Error("DDL bounded lock rollback failed " + f + JSON.stringify(pair));
      console.log(
        "PASS: " +
          f.slice(0, 14) +
          " DDL blocked by live-like transaction fails safely after5s, schema/data unchanged"
      );
      const prepare = f.startsWith("20261126000023")
        ? "ALTER TABLE public.users ADD COLUMN staff_access_generation integer;"
        : "CREATE TABLE public.classes(local_sentinel integer);";
      const cleanup = f.startsWith("20261126000023")
        ? "ALTER TABLE public.users DROP COLUMN staff_access_generation;"
        : "DROP TABLE public.classes;";
      sql(prepare);
      const conflictSchema = schemaFingerprint();
      const conflict = await asyncSql(migration);
      if (
        conflict.code === 0 ||
        !conflict.err.includes("already exists") ||
        conflictSchema !== schemaFingerprint() ||
        before !== fingerprint()
      )
        throw Error("Conflicting object must fail without partial change");
      sql(cleanup);
    }
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
    if (before !== fingerprint()) throw Error("Baseline data changed");
  }
  console.log(
    "PASS: populated001–018 upgraded019→024,14 old table fingerprints preserved; injected schema/ACL/data rollback"
  );
  const result = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/backend-final-gap-regression.sql"), "utf8")
  );
  if (
    ![
      "PASS_GAP_CORE",
      "PASS_GAP_ONBOARDING_BOUNDARY",
      "PASS_GAP_MOD13_COMPATIBILITY",
      "PASS_GAP_PERIOD_INDEPENDENCE",
      "PASS_GAP_ATOMIC_SUBMISSION",
    ].every((marker) => result.includes(marker))
  )
    throw Error("Gap core missing");
  console.log(
    "PASS: STAFF management/session/RLS, onboarding boundary, MOD13 approval and independent class/period catalogs"
  );
  if (!result.includes("PASS_GAP_SECURITY_ROLLBACK_CATALOG"))
    throw Error("Security regression incomplete");
  console.log(
    "PASS: real authenticated RLS, ACL, actor/target restrictions, audit/cache rollback, master validation"
  );
  async function overlap(
    firstCall,
    secondCall,
    afterWait = "",
    requireWait = true,
    holdSeconds = 1.5
  ) {
    const child = spawn(path.join(bin, "psql"), args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "",
      err = "",
      readyResolve,
      readyReject;
    const ready = new Promise((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
    });
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      readyReject(Error("Local lock barrier timeout"));
    }, 15000);
    const done = new Promise((resolve, reject) => {
      child.stdout.on("data", (bytes) => {
        out += bytes;
        if (out.includes("HOLDING_KEY_LOCK")) readyResolve();
      });
      child.stderr.on("data", (bytes) => {
        err += bytes;
      });
      child.once("error", (e) => {
        readyReject(e);
        reject(e);
      });
      child.once("close", (code) => {
        clearTimeout(timeout);
        if (!out.includes("HOLDING_KEY_LOCK")) readyReject(Error(err));
        resolve({ code, out, err });
      });
    });
    void done.catch(() => {});
    child.stdin.end(
      prefix +
        "BEGIN;" +
        firstCall +
        `\n\\echo HOLDING_KEY_LOCK\nSELECT pg_sleep(${holdSeconds}); ` +
        afterWait +
        " COMMIT;\n"
    );
    try {
      await ready;
      const since = Date.now();
      const other = await Promise.all(
        (Array.isArray(secondCall) ? secondCall : [secondCall]).map(asyncSql)
      );
      if (requireWait && Date.now() - since < 500) throw Error("No real lock wait observed");
      return [await done, ...other];
    } finally {
      if (child.exitCode === null) child.kill("SIGTERM");
      await done.catch(() => {});
    }
  }

  const review = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/staff-catalog-review-regression.sql"), "utf8")
  );
  if (
    !["PASS_STAFF_CATALOG_REVIEW", "PASS_STAFF_CATALOG_ISOLATION"].every((marker) =>
      review.includes(marker)
    )
  )
    throw Error("Review regression missing");
  console.log(
    "PASS:023/024 review null guards, private ACL, status/RLS, idempotency expiry and catalog boundaries"
  );
  const actor = "'11111111-1111-4111-8111-111111111111'",
    staff = "'11111111-1111-4111-8111-111111111112'";
  const rename = (old, name, key) =>
    `SELECT public.rpc_admin_manage_staff(${staff},${actor},'rename','{"full_name":"${name}","expected_value":"${old}"}','${key}','req_concurrent');`;
  let pair = await overlap(
    rename("Staff Updated", "Concurrent One", "concurrent_same_01"),
    rename("Staff Updated", "Concurrent One", "concurrent_same_01")
  );
  if (pair.some((x) => x.code !== 0)) throw Error("Same key race " + JSON.stringify(pair));
  sql(
    "SELECT public.local_gap_assert((SELECT count(*)=1 FROM public.audit_logs WHERE action='STAFF_NAME_UPDATED' AND after_data->>'full_name'='Concurrent One'),'same key one audit');"
  );
  console.log("PASS: concurrent same key replay produces one change/audit/cache");
  pair = await overlap(
    rename("Concurrent One", "Concurrent Two", "concurrent_cas_01"),
    rename("Concurrent One", "Concurrent Three", "concurrent_cas_02")
  );
  if (pair[0].code !== 0 || pair[1].code === 0 || !pair[1].err.includes("STATE_CONFLICT"))
    throw Error("CAS race " + JSON.stringify(pair));
  console.log("PASS: different keys with same expected value serialize, stale writer rejected");
  pair = await overlap(
    `SELECT public.rpc_admin_manage_staff(${staff},${actor},'deactivate','{"reason":"Concurrent status test.","confirmed":true}','concurrent_deact_01','req');`,
    `SELECT public.local_gap_assert(NOT public.rpc_staff_session(${staff},${staff},2,floor(extract(epoch FROM clock_timestamp()))::bigint),'session recheck after status lock');`
  );
  if (pair.some((x) => x.code !== 0)) throw Error("Session status race " + JSON.stringify(pair));
  console.log("PASS: session recheck waits for status lock and denies deactivated STAFF");
  sql(
    `SELECT public.rpc_admin_catalog('classes',NULL,${actor},'{"name":"IF-RACE","status":"ACTIVE"}','race_class_create_01','req');`
  );
  const deactivate = (name) =>
    `SELECT public.rpc_admin_catalog('classes',id,${actor},jsonb_build_object('name',name,'status','INACTIVE','expected_updated_at',updated_at),'race_deact_${name}','req') FROM public.classes WHERE name='${name}';`;
  const apply = (name) =>
    `INSERT INTO public.komting_applications(user_id,student_id,class_name,identity_photo_storage_key,status) VALUES('11111111-1111-4111-8111-111111111113','LOCAL-RACE','${name}','offline/race','PENDING_REVIEW');`;
  pair = await overlap(deactivate("IF-RACE"), apply("IF-RACE"));
  if (pair[0].code !== 0 || pair[1].code === 0 || !pair[1].err.includes("CLASS_NOT_ACTIVE"))
    throw Error("Class lock race " + JSON.stringify(pair));
  sql(
    `SELECT public.rpc_admin_catalog('classes',NULL,${actor},'{"name":"IF-PENDING","status":"ACTIVE"}','pending_class_create_01','req');`
  );
  pair = await overlap(apply("IF-PENDING"), deactivate("IF-PENDING"));
  if (pair[0].code !== 0 || pair[1].code === 0 || !pair[1].err.includes("CLASS_IN_USE"))
    throw Error("Pending class race " + JSON.stringify(pair));
  console.log(
    "PASS: class deactivation versus pending submission serialized safely in both orders"
  );
  const period = (key) =>
    `SELECT public.rpc_admin_catalog('academic-periods',NULL,${actor},'{"code":"CONCURRENT_PERIOD","label":"Parallel test","starts_on":"2026-01-01","ends_on":"2026-12-31","status":"ACTIVE"}','${key}','req');`;
  pair = await overlap(period("period_race_01"), period("period_race_02"));
  if (pair[0].code !== 0 || pair[1].code === 0 || !pair[1].err.includes("DUPLICATE"))
    throw Error("Period unique race " + JSON.stringify(pair));
  console.log("PASS: concurrent period identity duplicates rejected without duplicate audit");
  sql(
    "INSERT INTO public.users(id,email,full_name,role,account_status) VALUES('11111111-1111-4111-8111-111111111118','submit-race@local.invalid','Submit Race','KOMTING','ACTIVE');"
  );
  const submit =
    "SELECT public.rpc_komting_submit_application('11111111-1111-4111-8111-111111111118','LOCAL-RACE','IF-LEGACY','applications/11111111-1111-4111-8111-111111111118/photo.png','req_submit_race');";
  pair = await overlap(submit, submit);
  if (
    pair[0].code !== 0 ||
    pair[1].code === 0 ||
    !pair[1].err.includes("APPLICATION_ALREADY_EXISTS")
  )
    throw Error("Submission duplicate race " + JSON.stringify(pair));
  sql(
    "SELECT public.local_gap_assert((SELECT count(*)=1 FROM public.komting_applications WHERE user_id='11111111-1111-4111-8111-111111111118'),'one submitted application');SELECT public.local_gap_assert((SELECT count(*)=1 FROM public.audit_logs WHERE actor_user_id='11111111-1111-4111-8111-111111111118' AND action='KOMTING_APPLICATION_SUBMITTED'),'one submitted audit');SELECT public.local_gap_assert((SELECT count(*)=1 FROM public.email_outbox WHERE recipient='submit-race@local.invalid'),'one submitted event');"
  );
  console.log(
    "PASS: atomic submission/audit/outbox, concurrent duplicate applicant creates one event"
  );
  const admin2 = "'11111111-1111-4111-8111-111111111121'";
  const invalidTarget = (target, who, key) =>
    `SELECT public.local_gap_error($call$SELECT public.rpc_admin_manage_staff(${target},${who},'rename','{"full_name":"Forbidden edit","expected_value":"Admin"}','${key}','req')$call$,'NOT_FOUND');`;
  pair = await overlap(
    `SELECT id FROM public.users WHERE id=${actor} FOR SHARE;`,
    `BEGIN;SELECT id FROM public.users WHERE id=${admin2} FOR SHARE;${invalidTarget(actor, admin2, "invalid_actor_pair_02")}COMMIT;`,
    invalidTarget(admin2, actor, "invalid_actor_pair_01"),
    false
  );
  if (pair.some((x) => x.code !== 0))
    throw Error("Invalid cross ADMIN targets must not deadlock " + JSON.stringify(pair));
  console.log("PASS: invalid cross-ADMIN targets rejected without acquiring target locks/deadlock");
  pair = await overlap(
    `SELECT id FROM public.users WHERE id=${staff} FOR UPDATE;`,
    `BEGIN;SELECT public.rpc_admin_manage_staff(${staff},${actor},'activate','{"reason":"Activation after row lock.","confirmed":true}','review_wait_activate_01','req');SELECT public.local_gap_assert((SELECT staff_relogin_after>transaction_timestamp()+interval '1 second' FROM public.users WHERE id=${staff}),'cutoff uses clock after row lock, not transaction start');COMMIT;`
  );
  if (pair.some((x) => x.code !== 0))
    throw Error("Wall clock after row lock " + JSON.stringify(pair));
  console.log("PASS: STAFF login cutoff uses actual time after waiting for target lock");
  sql(
    `SELECT public.rpc_admin_catalog('classes',NULL,${actor},'{"name":"IF-EXPIRY-REVIEW","status":"ACTIVE"}','review_wait_expiry_01','req');`
  );
  pair = await overlap(
    `SELECT pg_advisory_xact_lock(hashtextextended('11111111-1111-4111-8111-111111111111:catalog:classes:create:review_wait_expiry_01',23));UPDATE public.idempotency_records SET created_at=clock_timestamp()-interval '1 day',expires_at=clock_timestamp()+interval '0.5 seconds' WHERE idempotency_key='review_wait_expiry_01';`,
    `SELECT public.local_gap_error($call$SELECT public.rpc_admin_catalog('classes',NULL,${actor},'{"name":"IF-EXPIRY-REVIEW","status":"ACTIVE"}','review_wait_expiry_01','req')$call$,'IDEMPOTENCY_KEY_EXPIRED');`
  );
  if (pair.some((x) => x.code !== 0))
    throw Error("Expiry recheck after key lock " + JSON.stringify(pair));
  console.log("PASS: idempotency expiry rechecked after advisory lock wait");
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
