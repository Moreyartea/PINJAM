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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm021-")),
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
const prefix = "SET pinjam.local_regression='isolated_021';\n";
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
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';"
  );
  const files = fs
    .readdirSync(path.join(repo, "supabase/migrations"))
    .filter((f) => /^202611260000\d{2}_.*\.sql$/.test(f) && f.slice(0,14)<= "20261126000021")
    .sort();
  if (files.length !== 21 || files.some((f, i) => Number(f.slice(12, 14)) !== i + 1))
    throw Error("Expected001–021 only");
  for (const f of files.slice(0, 20))
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
  const core = fs.readFileSync(
    path.join(repo, "supabase/tests/admin-corrections-regression.sql"),
    "utf8"
  );
  sql(
    "SET pinjam.local_regression='isolated_019';" +
      core.slice(0, core.indexOf("CREATE FUNCTION pg_temp.assert_true"))
  );
  const late = fs.readFileSync(
    path.join(repo, "supabase/tests/late-pickup-regression.sql"),
    "utf8"
  );
  // Existing real business fixtures/helpers, not copied simplified schema.
  sql(
    "SET pinjam.local_regression='isolated_020';" +
      late.slice(0, late.indexOf("DO $$ DECLARE b UUID;"))
  );
  sql("SELECT public.local_late_fixture('pre021_existing');");
  const baselineSql =
    "SELECT jsonb_object_agg(t,h) FROM (SELECT 'users' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.users x UNION ALL SELECT 'komting_assignments' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.komting_assignments x UNION ALL SELECT 'bookings' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.bookings x UNION ALL SELECT 'loans' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.loans x UNION ALL SELECT 'projectors' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.projectors x UNION ALL SELECT 'qr_tokens' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.qr_tokens x UNION ALL SELECT 'return_inspections' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.return_inspections x UNION ALL SELECT 'maintenance_records' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.maintenance_records x UNION ALL SELECT 'audit_logs' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.audit_logs x UNION ALL SELECT 'email_outbox' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.email_outbox x UNION ALL SELECT 'idempotency_records' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY id),'')) AS h FROM public.idempotency_records x) fingerprints;";
  const baseline = sql(baselineSql).trim();
  const migration = fs.readFileSync(path.join(repo, "supabase/migrations", files[20]), "utf8");
  const failed = await asyncSql(
    migration.replace(
      /COMMIT;\s*$/,
      "DO $$ BEGIN RAISE EXCEPTION 'INJECTED_021_DDL_FAILURE'; END $$; COMMIT;"
    )
  );
  if (
    failed.code === 0 ||
    !failed.err.includes("INJECTED_021_DDL_FAILURE") ||
    sql(
      "SELECT to_regprocedure('public.rpc_expire_bookings(integer,text)') IS NULL AND to_regclass('public.idx_bookings_expiry_due') IS NULL AND to_regclass('public.projector_physical_observations') IS NULL AND to_regclass('public.booking_midnight_checks') IS NULL AND to_regprocedure('public.rpc_check_midnight_bookings(integer,text)') IS NULL;"
    ).trim() !== "t"
  )
    throw Error("021 DDL rollback failed");
  const oldFunctionIds = sql(
    "SELECT string_agg(oid::text,',' ORDER BY oid) FROM pg_proc WHERE pronamespace='public'::regnamespace;"
  ).trim();
  const oldFunctionsSql = `SELECT md5(string_agg(oid::text||prosrc||coalesce(proacl::text,''),chr(10) ORDER BY oid)) FROM pg_proc WHERE oid IN (${oldFunctionIds});`;
  const oldFunctions = sql(oldFunctionsSql).trim();
  run("psql", [...args, "-f", path.join(repo, "supabase/migrations", files[20])]);
  if (sql(oldFunctionsSql).trim() !== oldFunctions)
    throw Error("021 changed a pre-existing function body/ACL");
  if (sql(baselineSql).trim() !== baseline) throw Error("021 changed existing booking data");
  console.log(
    "PASS: real001–021 schema,11 baseline fingerprints, existing function bodies/ACL and DDL rollback"
  );
  const result = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/booking-expiry-regression.sql"), "utf8")
  );
  if (!result.includes("PASS_EXPIRY_CORE")) throw Error("Core expiry tests did not complete");
  console.log(
    "PASS: exact expiry guards, immutable QR/unit/loan, audit/outbox, replay, ACL and rollback"
  );
  async function overlap(firstCall, secondCall, afterWait = "", requireWait = true) {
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
        "\n\\echo HOLDING_KEY_LOCK\nSELECT pg_sleep(1.5); " +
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

  const midnightCore = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/booking-midnight-regression.sql"), "utf8")
  );
  if (!midnightCore.includes("PASS_MIDNIGHT_CORE")) throw Error("Midnight core incomplete");
  console.log(
    "PASS: midnight historical evidence, missing-proof ADMIN review, cancellation/revocation/outbox, replay, ACL and rollback"
  );
  const staff = "11111111-1111-4111-8111-111111111112";
  const getId = (label) =>
    sql(`SELECT booking_id FROM public.local_late_cases WHERE label='${label}';`).trim();
  const lateCall = (label) => `SELECT public.local_late_call('${label}','expiry_race_001');`;
  const worker = "SELECT public.rpc_expire_bookings(500,'req_expiry_race');";
  sql("SELECT public.local_late_fixture('expiry_first');");
  let races = await overlap(worker, lateCall("expiry_first"));
  if (
    races.some((r) => r.code !== 0) ||
    sql(`SELECT status FROM public.bookings WHERE id='${getId("expiry_first")}';`).trim() !==
      "FULFILLED"
  )
    throw Error("Expiry-first late pickup failed: " + JSON.stringify(races));
  console.log("PASS: real expiry commit then ADMIN late pickup succeeds using original QR");
  sql("SELECT public.local_late_fixture('late_first');");
  races = await overlap(lateCall("late_first"), worker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(`SELECT status FROM public.bookings WHERE id='${getId("late_first")}';`).trim() !==
      "FULFILLED"
  )
    throw Error("Worker overwrote late pickup");
  sql("SELECT public.local_late_fixture('normal_first',false);");
  const normalId = getId("normal_first");
  const normalHash = sql(
    `SELECT token_hash FROM public.qr_tokens WHERE booking_id='${normalId}';`
  ).trim();
  races = await overlap(
    `SELECT public.rpc_staff_confirm_pickup('${normalId}','${staff}','${normalHash}','KOMTING');`,
    worker,
    "",
    false
  );
  if (
    races.some((r) => r.code !== 0) ||
    sql(`SELECT status FROM public.bookings WHERE id='${normalId}';`).trim() !== "FULFILLED"
  )
    throw Error("Worker overwrote normal pickup");
  console.log("PASS: worker never overwrites FULFILLED normal/late pickup");
  sql("SELECT public.local_late_fixture('two_workers');");
  races = await overlap(worker, worker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      `SELECT count(*) FROM public.audit_logs WHERE action='BOOKING_EXPIRED' AND entity_id='${getId("two_workers")}';`
    ).trim() !== "1"
  )
    throw Error("Concurrent workers duplicated expiry");
  console.log("PASS: two workers SKIP LOCKED and one business audit/outbox per booking");
  sql("SELECT public.local_late_fixture('cancel_first');");
  const cancelId = getId("cancel_first");
  const owner = sql(`SELECT komting_id FROM public.bookings WHERE id='${cancelId}';`).trim();
  races = await overlap(
    `SELECT public.rpc_komting_cancel_booking('${cancelId}','${owner}','Local cancellation race.');`,
    worker,
    "",
    false
  );
  if (
    races.some((r) => r.code !== 0) ||
    sql(`SELECT status FROM public.bookings WHERE id='${cancelId}';`).trim() !== "CANCELLED"
  )
    throw Error("Worker overwrote cancellation");
  console.log("PASS: concurrent cancellation remains CANCELLED, without duplicate expiry");
  sql("SELECT public.local_late_fixture('expired_normal');");
  races = await overlap(
    worker,
    `SELECT public.rpc_staff_confirm_pickup('${getId("expired_normal")}','${staff}',encode(sha256(convert_to('expired_normal','UTF8')),'hex'),'KOMTING');`
  );
  if (races[0].code !== 0 || races[1].code === 0 || !races[1].err.includes("BOOKING_NOT_CONFIRMED"))
    throw Error("Normal pickup revived expired booking");
  console.log("PASS: expiry wins versus normal pickup; no window bypass");

  const midnightWorker = "SELECT public.rpc_check_midnight_bookings(100,'req_midnight_race');";
  sql("SELECT public.local_midnight_fixture('midnight_late_wins','BORROWED');");
  races = await overlap(lateCall("midnight_late_wins"), midnightWorker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(`SELECT status FROM public.bookings WHERE id='${getId("midnight_late_wins")}';`).trim() !==
      "FULFILLED"
  )
    throw Error("Midnight overwrote late handover");
  sql("SELECT public.local_midnight_fixture('midnight_cancel_wins','BORROWED');");
  races = await overlap(midnightWorker, lateCall("midnight_cancel_wins"));
  if (
    races[0].code !== 0 ||
    races[1].code === 0 ||
    !races[1].err.includes("LATE_PICKUP_NOT_ELIGIBLE")
  )
    throw Error("Late pickup revived midnight cancellation");
  console.log(
    "PASS: midnight cancellation/late handover in both lock orders, no FULFILLED overwrite"
  );
  sql("SELECT public.local_midnight_fixture('midnight_twice','BORROWED');");
  races = await overlap(midnightWorker, midnightWorker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      `SELECT count(*) FROM public.booking_midnight_checks WHERE booking_id='${getId("midnight_twice")}';`
    ).trim() !== "1" ||
    sql(
      `SELECT count(*) FROM public.email_outbox WHERE deduplication_key='booking_cancelled:${getId("midnight_twice")}';`
    ).trim() !== "1"
  )
    throw Error("Concurrent midnight duplicated cancellation");
  console.log("PASS: two midnight workers produce one immutable decision/cancellation/email");
  sql("SELECT public.local_midnight_fixture('midnight_audit_fault','BORROWED');");
  sql(
    "CREATE TRIGGER midnight_audit_fault BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.local_expiry_reject();"
  );
  const failedMidnight = await asyncSql(midnightWorker);
  sql("DROP TRIGGER midnight_audit_fault ON public.audit_logs;");
  const faultId = getId("midnight_audit_fault");
  if (
    failedMidnight.code === 0 ||
    !failedMidnight.err.includes("INJECTED_EXPIRY_FAILURE") ||
    sql(
      `SELECT b.status='CONFIRMED' AND q.revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.booking_midnight_checks WHERE booking_id=b.id) AND NOT EXISTS(SELECT 1 FROM public.email_outbox WHERE deduplication_key='booking_cancelled:'||b.id::text) FROM public.bookings b JOIN public.qr_tokens q ON q.booking_id=b.id WHERE b.id='${faultId}';`
    ).trim() !== "t"
  )
    throw Error("Midnight audit failure left partial changes");
  console.log("PASS: midnight audit failure rolls back booking, QR, decision and outbox");

  for (const first of ["normal", "midnight"]) {
    const label = "midnight_normal_" + first;
    sql(`SELECT public.local_midnight_fixture('${label}','BORROWED',true,false);`);
    const booking = getId(label);
    const normal = `SELECT public.rpc_staff_confirm_pickup('${booking}','${staff}',encode(sha256(convert_to('${label}','UTF8')),'hex'),'KOMTING');`;
    const pair =
      first === "normal"
        ? await overlap(normal, midnightWorker, "", false)
        : await overlap(midnightWorker, normal);
    if (
      pair[0].code !== 0 ||
      (first === "normal" && pair[1].code !== 0) ||
      (first === "midnight" &&
        (pair[1].code === 0 || !pair[1].err.includes("BOOKING_NOT_CONFIRMED"))) ||
      sql(`SELECT status FROM public.bookings WHERE id='${booking}';`).trim() !==
        (first === "normal" ? "FULFILLED" : "CANCELLED")
    )
      throw Error("Midnight/normal pickup race failed");
  }
  console.log(
    "PASS: midnight versus normal pickup in both lock orders preserves FULFILLED or cancellation"
  );

  // Hold the first projector while a cursor snapshots >one fetch batch. Another worker
  // commits AVAILABLE decisions on rows not yet fetched; stale NOT EXISTS must be rechecked.
  sql(
    `DO $$ BEGIN FOR i IN 1..60 LOOP PERFORM public.local_midnight_fixture('cursor_review_'||i,CASE WHEN i%2=0 THEN NULL ELSE 'AVAILABLE' END); END LOOP; END $$;`
  );
  const firstProjector = sql(
    "SELECT b.projector_id FROM public.bookings b JOIN public.local_late_cases c ON c.booking_id=b.id WHERE c.label LIKE 'cursor_review_%' ORDER BY b.booking_date,b.id LIMIT 1;"
  ).trim();
  const cursorRaces = await overlap(
    `SELECT id FROM public.projectors WHERE id='${firstProjector}' FOR UPDATE;`,
    [
      `SET application_name='review021_cursor_waiter'; SELECT public.rpc_check_midnight_bookings(500,'req_cursor_waiter');`,
      `DO $$ DECLARE deadline timestamptz:=clock_timestamp()+interval '5 seconds'; BEGIN
       LOOP EXIT WHEN EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='review021_cursor_waiter' AND cardinality(pg_blocking_pids(pid))>0);
        IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'No cursor wait barrier'; END IF; PERFORM pg_sleep(0.01);
       END LOOP; END $$; SELECT public.rpc_check_midnight_bookings(500,'req_cursor_competitor');`,
    ]
  );
  if (cursorRaces.some((r) => r.code !== 0))
    throw Error("Stale cursor/checkpoint race: " + cursorRaces.map((r) => r.err).join(""));
  if (
    sql(
      "SELECT count(*) FROM public.booking_midnight_checks m JOIN public.local_late_cases c ON c.booking_id=m.booking_id WHERE c.label LIKE 'cursor_review_%';"
    ).trim() !== "60"
  )
    throw Error("Cursor race lost decisions");
  if (
    sql(
      "SELECT count(*)=60 AND count(*) FILTER(WHERE action='BOOKING_MIDNIGHT_AVAILABLE')=30 AND count(*) FILTER(WHERE action='BOOKING_MIDNIGHT_REVIEW_REQUIRED')=30 FROM public.audit_logs WHERE entity_id IN(SELECT booking_id::text FROM public.local_late_cases WHERE label LIKE 'cursor_review_%');"
    ).trim() !== "t"
  )
    throw Error("Cursor race duplicated/misclassified business audit");
  console.log(
    "PASS: stale multi-fetch cursor rechecks AVAILABLE/NEEDS_ADMIN checkpoints after concurrent commit"
  );
  const mod14Regression = sql(core.slice(core.indexOf("CREATE FUNCTION pg_temp.assert_true")));
  if (!mod14Regression.includes("PASS_SQL_CORE")) throw Error("019 regression under021 incomplete");
  const lateRegression = sql(late.slice(late.indexOf("DO $$ DECLARE b UUID;")));
  if (!lateRegression.includes("PASS_LATE_SQL_CORE"))
    throw Error("020 regression under021 incomplete");
  console.log(
    "PASS: original019/020 SQL core including normal/late original-QR return and maintenance works under021 triggers"
  );
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
