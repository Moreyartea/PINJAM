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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm022-")),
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
const prefix = "SET pinjam.local_regression='isolated_022';\n";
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
    .filter((f) => /^202611260000\d{2}_.*\.sql$/.test(f) && f.slice(0,14)<= "20261126000022")
    .sort();
  if (files.length !== 22 || files.some((f, i) => Number(f.slice(12, 14)) !== i + 1))
    throw Error("Expected001–022 only");
  for (const f of files.slice(0, 21))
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
  sql(
    "SET pinjam.local_regression='isolated_020';" +
      late.slice(0, late.indexOf("DO $$ DECLARE b UUID;"))
  );
  const fingerprint = () =>
    sql(
      "SELECT jsonb_object_agg(t,h) FROM (SELECT 'users' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.users x UNION ALL SELECT 'komting_assignments' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.komting_assignments x UNION ALL SELECT 'bookings' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.bookings x UNION ALL SELECT 'loans' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.loans x UNION ALL SELECT 'projectors' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.projectors x UNION ALL SELECT 'qr_tokens' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.qr_tokens x UNION ALL SELECT 'return_inspections' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.return_inspections x UNION ALL SELECT 'maintenance_records' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.maintenance_records x UNION ALL SELECT 'audit_logs' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.audit_logs x UNION ALL SELECT 'email_outbox' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.email_outbox x UNION ALL SELECT 'idempotency_records' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.idempotency_records x UNION ALL SELECT 'loan_fines' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.loan_fines x UNION ALL SELECT 'projector_physical_observations' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.projector_physical_observations x UNION ALL SELECT 'booking_midnight_checks' AS t,md5(coalesce(string_agg(to_jsonb(x)::text,chr(10) ORDER BY to_jsonb(x)::text),'')) AS h FROM public.booking_midnight_checks x) fingerprints;"
    ).trim();
  const before = fingerprint();
  const oldIds = sql(
    "SELECT string_agg(oid::text,',' ORDER BY oid) FROM pg_proc WHERE pronamespace='public'::regnamespace;"
  ).trim();
  const oldFunctions = () =>
    sql(
      `SELECT md5(string_agg(oid::text||prosrc||coalesce(proacl::text,''),chr(10) ORDER BY oid)) FROM pg_proc WHERE oid IN (${oldIds});`
    ).trim();
  const oldHash = oldFunctions();
  const migration = fs.readFileSync(path.join(repo, "supabase/migrations", files[21]), "utf8");
  const failed = await asyncSql(
    migration.replace(
      /COMMIT;\s*$/,
      "DO $$ BEGIN RAISE EXCEPTION 'INJECTED_022_DDL';END $$;COMMIT;"
    )
  );
  if (
    failed.code === 0 ||
    before !== fingerprint() ||
    oldHash !== oldFunctions() ||
    !failed.err.includes("INJECTED_022_DDL") ||
    sql(
      "SELECT to_regprocedure('public.rpc_enqueue_overdue_reminders(integer,text)') IS NULL AND to_regprocedure('public.rpc_enqueue_pickup_reminders(integer,text)') IS NULL;"
    ).trim() !== "t"
  )
    throw Error("022 DDL rollback failed");
  run("psql", [...args, "-f", path.join(repo, "supabase/migrations", files[21])]);
  if (before !== fingerprint() || oldHash !== oldFunctions())
    throw Error("022 mutated baseline/functions/ACL");
  console.log(
    "PASS: schema001–022,14 baseline fingerprints/old function ACL preserved and DDL rollback"
  );
  const result = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/reminder-regression.sql"), "utf8")
  );
  if (!result.includes("PASS_REMINDER_CORE")) throw Error("Reminder SQL core incomplete");
  console.log(
    "PASS: overdue eligibility, once-only outbox/audit, no state/fine mutation, privileges and atomic rollback"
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

  const pickupCore = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/pickup-reminder-regression.sql"), "utf8")
  );
  if (!pickupCore.includes("PASS_PICKUP_REMINDER_CORE"))
    throw Error("Pickup reminder core incomplete");
  console.log(
    "PASS: pickup30-minute policy, confirmed/future/terminal guards, dedup, batching, wall clock and rollback"
  );
  const worker = "SELECT public.rpc_enqueue_overdue_reminders(500,'req_overdue_race');";
  sql("SELECT public.local_reminder_loan('overdue_two_workers');");
  let races = await overlap(worker, worker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      "SELECT count(*) FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:'||(SELECT id::text FROM public.loans WHERE booking_id=(SELECT booking_id FROM public.local_late_cases WHERE label='overdue_two_workers'));"
    ).trim() !== "1"
  )
    throw Error("Overdue concurrent deduplication failed");
  console.log("PASS: two overdue producers enqueue once");
  sql("SELECT public.local_reminder_loan('overdue_return_first');");
  const loanId = (label) =>
    sql(
      `SELECT id FROM public.loans WHERE booking_id=(SELECT booking_id FROM public.local_late_cases WHERE label='${label}');`
    ).trim();
  const handover = (label) =>
    `SELECT public.rpc_staff_confirm_return('${loanId(label)}','11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('${label}','UTF8')),'hex'),'KOMTING');`;
  races = await overlap(handover("overdue_return_first"), worker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      `SELECT count(*) FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:${loanId("overdue_return_first")}';`
    ).trim() !== "0"
  )
    throw Error("Overdue enqueued after returned loan");
  sql("SELECT public.local_reminder_loan('overdue_producer_first');");
  races = await overlap(worker, handover("overdue_producer_first"));
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      `SELECT status FROM public.loans WHERE id='${loanId("overdue_producer_first")}';`
    ).trim() !== "RETURNED"
  )
    throw Error("Reminder/return deadlock or mutation");
  console.log(
    "PASS: return/overdue producer both lock orders, no auto return or physical mutation"
  );

  sql(
    `DO $$ BEGIN FOR i IN 1..60 LOOP PERFORM public.local_reminder_loan('overdue_cursor_'||i);END LOOP;END $$;`
  );
  const firstBooking = sql(
    "SELECT b.id FROM public.bookings b JOIN public.local_late_cases c ON c.booking_id=b.id WHERE c.label LIKE 'overdue_cursor_%' ORDER BY b.estimated_return_at,b.id LIMIT 1;"
  ).trim();
  races = await overlap(`SELECT id FROM public.bookings WHERE id='${firstBooking}' FOR UPDATE;`, [
    "SET application_name='overdue_cursor_waiter'; SELECT public.rpc_enqueue_overdue_reminders(500,'req_overdue_cursor');",
    `DO $$ DECLARE deadline timestamptz:=clock_timestamp()+interval '5 seconds';BEGIN
     LOOP EXIT WHEN EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='overdue_cursor_waiter' AND cardinality(pg_blocking_pids(pid))>0);
      IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'No cursor barrier';END IF;PERFORM pg_sleep(0.01);
     END LOOP;END $$; SELECT public.rpc_enqueue_overdue_reminders(500,'req_overdue_competitor');`,
  ]);
  if (races.some((r) => r.code !== 0))
    throw Error("Overdue cursor dedup failure: " + races.map((r) => r.err).join(""));
  if (
    sql(
      "SELECT count(*) FROM public.email_outbox e JOIN public.loans l ON e.deduplication_key='loan_overdue_reminder:'||l.id::text JOIN public.local_late_cases c ON c.booking_id=l.booking_id WHERE c.label LIKE 'overdue_cursor_%';"
    ).trim() !== "60"
  )
    throw Error("Overdue lost/duplicated events");
  if (
    sql(
      "SELECT count(*) FROM public.audit_logs a JOIN public.loans l ON a.entity_id=l.id::text JOIN public.local_late_cases c ON c.booking_id=l.booking_id WHERE c.label LIKE 'overdue_cursor_%' AND a.action='LOAN_OVERDUE_REMINDER_QUEUED';"
    ).trim() !== "60"
  )
    throw Error("Overdue duplicated audit");
  console.log(
    "PASS: old cursor snapshot with concurrent commit preserves60 reminders/audits exactly once"
  );

  const pickupWorker = "SELECT public.rpc_enqueue_pickup_reminders(500,'req_pickup_race');";
  const bookId = (label) =>
    sql(`SELECT booking_id FROM public.local_late_cases WHERE label='${label}';`).trim();
  sql("SELECT public.local_pickup_reminder_fixture('pickup_two_workers');");
  races = await overlap(pickupWorker, pickupWorker, "", false);
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      `SELECT count(*) FROM public.audit_logs WHERE action='BOOKING_PICKUP_REMINDER_QUEUED' AND entity_id='${bookId("pickup_two_workers")}';`
    ).trim() !== "1"
  )
    throw Error("Pickup reminders duplicated");
  for (const first of ["pickup", "producer", "cancel"]) {
    const label = "pickup_status_race_" + first;
    sql(`SELECT public.local_pickup_reminder_fixture('${label}');`);
    const b = bookId(label);
    const statusCall =
      first === "cancel"
        ? `SELECT public.rpc_komting_cancel_booking('${b}',(SELECT komting_id FROM public.bookings WHERE id='${b}'),'Cancel before reminder.');`
        : `SELECT public.rpc_staff_confirm_pickup('${b}','11111111-1111-4111-8111-111111111112',encode(sha256(convert_to('${label}','UTF8')),'hex'),'KOMTING');`;
    races =
      first === "producer"
        ? await overlap(pickupWorker, statusCall)
        : await overlap(statusCall, pickupWorker, "", false);
    if (races.some((r) => r.code !== 0))
      throw Error("Pickup reminder status race: " + races.map((r) => r.err).join(""));
    const count = sql(
      `SELECT count(*) FROM public.audit_logs WHERE action='BOOKING_PICKUP_REMINDER_QUEUED' AND entity_id='${b}';`
    ).trim();
    if (count !== (first === "producer" ? "1" : "0")) throw Error("Reminder after terminal status");
  }
  console.log(
    "PASS: pickup producer versus pickup/cancel and two producers, status checked under lock"
  );

  sql("SELECT public.local_reminder_loan('overdue_repeatable_snapshot');");
  const rrLoan = loanId("overdue_repeatable_snapshot");
  const rrRace = await overlap(
    "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; SELECT count(*) FROM public.audit_logs;",
    `SELECT public.rpc_enqueue_overdue_reminders(500,'req_rr_competitor'); DELETE FROM public.email_outbox WHERE deduplication_key='loan_overdue_reminder:${rrLoan}';`,
    "SELECT public.rpc_enqueue_overdue_reminders(500,'req_rr_old_snapshot');",
    false
  );
  const rrMarkers = sql(
    `SELECT count(*) FROM public.audit_logs WHERE action='LOAN_OVERDUE_REMINDER_QUEUED' AND entity_id='${rrLoan}';`
  ).trim();
  if (
    rrRace[1].code !== 0 ||
    rrRace[0].code === 0 ||
    !rrRace[0].err.includes("PINJAM_REMINDER:TRANSACTION_CONFLICT")
  )
    throw Error(
      "Repeatable-read old snapshot: marker count=" +
        rrMarkers +
        "; " +
        rrRace.map((r) => r.err).join("")
    );
  if (
    sql(
      `SELECT count(*) FROM public.audit_logs WHERE action='LOAN_OVERDUE_REMINDER_QUEUED' AND entity_id='${rrLoan}';`
    ).trim() !== "1"
  )
    throw Error("RR replay duplicated marker");
  console.log(
    "PASS: unsupported repeatable-read old snapshot fails closed after concurrent enqueue/outbox purge"
  );

  for (const isolation of ["REPEATABLE READ", "SERIALIZABLE"])
    for (const rpc of ["rpc_enqueue_pickup_reminders", "rpc_enqueue_overdue_reminders"]) {
      const denied = await asyncSql(
        `BEGIN ISOLATION LEVEL ${isolation}; SELECT public.${rpc}(1,'req_isolation_guard');COMMIT;`
      );
      if (denied.code === 0 || !denied.err.includes("PINJAM_REMINDER:TRANSACTION_CONFLICT"))
        throw Error("Unsupported isolation admitted");
    }
  console.log("PASS: both producers deny repeatable-read/serializable without business effects");
  sql("SELECT public.local_late_fixture('review_reminder_expiry');");
  races = await overlap(
    "SELECT public.rpc_expire_bookings(500,'req_expiry_reminder_review');",
    pickupWorker,
    "",
    false
  );
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      "SELECT status FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='review_reminder_expiry');"
    ).trim() !== "EXPIRED"
  )
    throw Error("Expiry/reminder race invalid");
  sql("SELECT public.local_late_fixture('review_reminder_late');");
  races = await overlap(
    "SELECT public.local_late_call('review_reminder_late','review_late_0001');",
    pickupWorker,
    "",
    false
  );
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      "SELECT status FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='review_reminder_late');"
    ).trim() !== "FULFILLED"
  )
    throw Error("Late/reminder race invalid");
  if (
    sql(
      "SELECT count(*) FROM public.email_outbox e JOIN public.local_late_cases c ON e.deduplication_key='booking_pickup_reminder:'||c.booking_id::text WHERE c.label IN('review_reminder_expiry','review_reminder_late');"
    ).trim() !== "0"
  )
    throw Error("Reminder revived expired/late booking");
  console.log(
    "PASS: actual expiry/ADMIN late pickup versus reminder, disjoint time eligibility and no status overwrite"
  );
  const reviewResult = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/reminder-review-regression.sql"), "utf8")
  );
  if (!reviewResult.includes("PASS_REMINDER_REVIEW"))
    throw Error("Review SQL assertions incomplete");
  console.log(
    "PASS: both RPC parameters/roles and final-summary failure roll back every event/audit"
  );
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
