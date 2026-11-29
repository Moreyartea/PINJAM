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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm020-")),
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
const prefix = "SET pinjam.local_regression='isolated_020';\n";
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
const actor = "11111111-1111-4111-8111-111111111111",
  loan = "44444444-4444-4444-8444-444444444441";
const call = (key, expected, next) =>
  `SELECT public.rpc_admin_correct_transaction('${loan}','${actor}',jsonb_build_object('reason','Concurrent correction test.','correction',jsonb_build_object('field','representative_name','expected_value','${expected}','new_value','${next}')),'${key}','req_race');`;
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
    .filter((f) => /^202611260000\d{2}_.*\.sql$/.test(f) && f.slice(0, 14) <= "20261126000020")
    .sort();
  if (files.length !== 20 || files.some((f, i) => Number(f.slice(12, 14)) !== i + 1))
    throw Error("Expected reviewed 001-020 migration set only");
  const core = fs.readFileSync(
    path.join(repo, "supabase/tests/admin-corrections-regression.sql"),
    "utf8"
  );
  const coreMarker = "CREATE FUNCTION pg_temp.assert_true";
  const coreOffset = core.indexOf(coreMarker);
  if (coreOffset < 0) throw Error("Missing core fixture boundary");
  for (const f of files.slice(0, 18))
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
  // Seed actual ACTIVE/RETURNED loans and inspection/maintenance history before upgrading.
  sql("SET pinjam.local_regression='isolated_019';\n" + core.slice(0, coreOffset));
  sql(`BEGIN;
    INSERT INTO public.qr_tokens(booking_id,loan_id,token_hash,scope,expires_at,pickup_used_at,return_used_at,created_at)
    VALUES
     ('33333333-3333-4333-8333-333333333331','44444444-4444-4444-8444-444444444441',repeat('a',64),'PICKUP_AND_RETURN',clock_timestamp()+interval '2 seconds','2026-11-28T02:00Z',NULL,'2026-11-28T01:00Z'),
     ('33333333-3333-4333-8333-333333333332','44444444-4444-4444-8444-444444444442',repeat('b',64),'PICKUP_AND_RETURN',clock_timestamp()+interval '2 seconds','2026-11-28T02:00Z','2026-11-28T03:00Z','2026-11-28T01:00Z');
    COMMIT; SELECT pg_sleep(2.1);`);
  const fingerprintSql = `SELECT jsonb_object_agg(tab, digest ORDER BY tab) FROM (
    SELECT tab, (xpath('/row/hash/text()', query_to_xml(format(
      'SELECT md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY id), %L)) AS hash FROM public.%I t', '', tab), false, true, '')))[1]::text AS digest
    FROM unnest(ARRAY['users','komting_assignments','bookings','loans','projectors','qr_tokens','return_inspections','maintenance_records','audit_logs','email_outbox','idempotency_records']) tab
  ) x;`;
  const baseline = sql(fingerprintSql).trim();
  const functionFingerprint = () =>
    sql(
      "SELECT md5(string_agg(oid::text||prosrc||coalesce(proacl::text,''), chr(10) ORDER BY oid)) FROM pg_proc WHERE pronamespace='public'::regnamespace;"
    ).trim();
  for (const f of files.slice(18)) {
    const migration = fs.readFileSync(path.join(repo, "supabase/migrations", f), "utf8");
    if (!/COMMIT;\s*$/.test(migration)) throw Error("Migration must have explicit final COMMIT");
    const beforeFunctions = functionFingerprint();
    const failed = await asyncSql(
      migration.replace(
        /COMMIT;\s*$/,
        "DO $$ BEGIN RAISE EXCEPTION 'INJECTED_MIGRATION_FAILURE'; END $$; COMMIT;"
      )
    );
    if (
      failed.code === 0 ||
      !failed.err.includes("INJECTED_MIGRATION_FAILURE") ||
      sql(fingerprintSql).trim() !== baseline ||
      functionFingerprint() !== beforeFunctions ||
      sql("SELECT to_regclass('public.late_pickup_authorizations') IS NULL;").trim() !== "t"
    )
      throw Error("Migration failed to roll back schema/ACL/data atomically: " + f);
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
    if (sql(fingerprintSql).trim() !== baseline)
      throw Error("Upgrade modified existing data: " + f);
  }
  console.log(
    "PASS: populated 001-018 upgrade through 019/020 preserves fingerprints; injected DDL failure rolls back schema/ACL/data"
  );
  // This is real full local schema/constraints; auth.uid is a stub, no remote Auth.
  const out = sql(core.slice(coreOffset));
  if (!out.includes("PASS_SQL_CORE")) throw Error("Core regression did not finish");
  console.log("PASS: real SQL guards, audit, replay, rollback, lifecycle and privileges");
  // Explicit stdout barrier proves the first RPC has executed while its transaction remains open.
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
  const same = await overlap(
    call("race_identical_01", "New", "Race One"),
    call("race_identical_01", "New", "Race One")
  );
  if (same.some((r) => r.code !== 0))
    throw Error("Identical concurrent replay failed: " + same.map((r) => r.err).join(""));
  if (
    sql("SELECT count(*) FROM public.audit_logs WHERE after_data->>'value'='Race One';").trim() !==
    "1"
  )
    throw Error("Concurrent replay duplicated audit");
  const competing = await overlap(
    call("race_distinct_01", "Race One", "Winner A"),
    call("race_distinct_02", "Race One", "Winner B")
  );
  if (
    competing.filter((r) => r.code === 0).length !== 1 ||
    !competing.find((r) => r.code !== 0)?.err.includes("CORRECTION_CONFLICT")
  )
    throw Error("Distinct-key CAS race did not yield one winner");
  const inactive = await overlap(
    `UPDATE public.users SET account_status='INACTIVE' WHERE id='${actor}';`,
    call("race_inactive_admin", "Winner A", "Forbidden")
  );
  if (
    inactive[0].code !== 0 ||
    inactive[1].code === 0 ||
    !inactive[1].err.includes("ACCOUNT_NOT_ACTIVE")
  )
    throw Error("Queued ADMIN deactivation was not rechecked");
  sql(`UPDATE public.users SET account_status='ACTIVE' WHERE id='${actor}';`);
  const rollback = await asyncSql(
    "BEGIN;" +
      call(
        "outer_rollback_01",
        sql(`SELECT representative_name FROM public.loans WHERE id='${loan}';`).trim(),
        "Rolled Back"
      ) +
      "ROLLBACK;"
  );
  if (
    rollback.code !== 0 ||
    sql(
      "SELECT count(*) FROM public.idempotency_records WHERE idempotency_key='outer_rollback_01';"
    ).trim() !== "0"
  )
    throw Error("Outer transaction rollback leaked cache");
  console.log("PASS: two-connection replay/CAS races and outer rollback");
  const late = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/late-pickup-regression.sql"), "utf8")
  );
  if (!late.includes("PASS_LATE_SQL_CORE")) throw Error("Late SQL core did not complete");
  console.log("PASS: late core and original expired QR return");

  const lateCall = (label, key = "late_race_0001") =>
    `SELECT public.local_late_call('${label}','${key}');`;
  let races = await overlap(lateCall("race_same"), lateCall("race_same"));
  if (races.some((r) => r.code !== 0))
    throw Error("Late same-key concurrent replay failed: " + races.map((r) => r.err).join(""));
  races = await overlap(
    lateCall("race_distinct", "late_distinct_01"),
    lateCall("race_distinct", "late_distinct_02")
  );
  if (
    races[0].code !== 0 ||
    races[1].code === 0 ||
    !races[1].err.includes("LATE_PICKUP_NOT_ELIGIBLE")
  )
    throw Error("Distinct late requests created duplicate or wrong conflict");
  for (const label of ["race_same", "race_distinct"]) {
    if (
      sql(
        `SELECT count(*) FROM public.loans WHERE booking_id=(SELECT booking_id FROM public.local_late_cases WHERE label='${label}');`
      ).trim() !== "1"
    )
      throw Error("Duplicate loan");
  }
  console.log("PASS: late identical-key replay and distinct-key single pickup");
  // Cancellation holds booking first; its actor FK must remain compatible with borrower serialization.
  const cancelId = sql(
    "SELECT booking_id FROM public.local_late_cases WHERE label='race_cancel';"
  ).trim();
  const cancelUser = sql(`SELECT komting_id FROM public.bookings WHERE id='${cancelId}';`).trim();
  const cancellation = await overlap(
    `SELECT id FROM public.bookings WHERE id='${cancelId}' FOR UPDATE;`,
    lateCall("race_cancel"),
    `SELECT public.rpc_komting_cancel_booking('${cancelId}','${cancelUser}','Cancellation race test.','req_cancel_race');`
  );
  if (
    cancellation[0].code !== 0 ||
    cancellation[1].code === 0 ||
    !cancellation[1].err.includes("LATE_PICKUP_NOT_ELIGIBLE") ||
    cancellation.some((r) => /deadlock|lock timeout/i.test(r.err))
  )
    throw Error(
      "Cancellation/late borrower FK lock inversion: " + cancellation.map((r) => r.err).join("")
    );
  if (
    sql(
      `SELECT status='CANCELLED' AND NOT EXISTS(SELECT 1 FROM public.loans WHERE booking_id='${cancelId}') FROM public.bookings WHERE id='${cancelId}';`
    ).trim() !== "t"
  )
    throw Error("Cancellation race left inconsistent data");
  console.log("PASS: cancellation versus late pickup has no borrower/FK deadlock");
  const inactiveId = sql(
    "SELECT booking_id FROM public.local_late_cases WHERE label='normal_actor_inactive';"
  ).trim();
  const inactiveHash = sql(
    `SELECT token_hash FROM public.qr_tokens WHERE booking_id='${inactiveId}';`
  ).trim();
  const inactiveStaff = "11111111-1111-4111-8111-111111111112";
  const deniedPickup = await overlap(
    `UPDATE public.users SET account_status='INACTIVE' WHERE id='${inactiveStaff}';`,
    `SELECT public.rpc_staff_confirm_pickup('${inactiveId}','${inactiveStaff}','${inactiveHash}','KOMTING');`,
    "",
    false
  );
  sql(`UPDATE public.users SET account_status='ACTIVE' WHERE id='${inactiveStaff}';`);
  if (
    deniedPickup[0].code !== 0 ||
    deniedPickup[1].code === 0 ||
    !deniedPickup[1].err.includes("FORBIDDEN")
  )
    throw Error(
      "Normal pickup authorized stale actor status: " + deniedPickup.map((r) => r.err).join("")
    );
  console.log("PASS: normal pickup rechecks actor deactivation after lock wait");
  sql("SELECT public.local_late_fixture('late_actor_inactive');");
  const deniedLate = await overlap(
    `UPDATE public.users SET account_status='INACTIVE' WHERE id='${actor}';`,
    lateCall("late_actor_inactive")
  );
  sql(`UPDATE public.users SET account_status='ACTIVE' WHERE id='${actor}';`);
  if (
    deniedLate[0].code !== 0 ||
    deniedLate[1].code === 0 ||
    !deniedLate[1].err.includes("ACCOUNT_NOT_ACTIVE")
  )
    throw Error("Late pickup failed actor lock revalidation");
  sql("SELECT public.local_late_fixture('correction_return');" + lateCall("correction_return"));
  const returnLoan = sql(
    "SELECT l.id FROM public.loans l JOIN public.local_late_cases c ON c.booking_id=l.booking_id WHERE c.label='correction_return';"
  ).trim();
  const correctedReturn = await overlap(
    `SELECT public.rpc_staff_confirm_return('${returnLoan}','${inactiveStaff}',encode(sha256(convert_to('correction_return','UTF8')),'hex'),'KOMTING',NULL,'NORMAL','COMPLETE','AVAILABLE','Before concurrent correction');`,
    `SELECT public.rpc_admin_correct_transaction('${returnLoan}','${actor}',jsonb_build_object('reason','Correction after concurrent return.','correction',jsonb_build_object('field','return_inspections.note','expected_value','Before concurrent correction','new_value','After concurrent correction')),'correction_return_01','req_concurrent_return');`
  );
  if (
    correctedReturn.some((r) => r.code !== 0) ||
    sql(
      `SELECT l.status='RETURNED' AND i.note='After concurrent correction' AND i.lifecycle_seq>l.lifecycle_seq FROM public.loans l JOIN public.return_inspections i ON i.loan_id=l.id WHERE l.id='${returnLoan}';`
    ).trim() !== "t"
  )
    throw Error(
      "Concurrent return/correction lifecycle failure: " +
        correctedReturn.map((r) => r.err).join("")
    );
  console.log(
    "PASS: late ADMIN deactivation and concurrent return/MOD14 correction serialize safely"
  );

  races = await overlap(
    `UPDATE public.bookings SET estimated_return_at=clock_timestamp()+interval '0.5 seconds' WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='queue_deadline');`,
    lateCall("queue_deadline")
  );
  if (races[1].code === 0 || !races[1].err.includes("LATE_PICKUP_WINDOW_CLOSED"))
    throw Error("Deadline after lock wait not enforced");
  console.log("PASS: late wall clock checked after lock wait");
  races = await overlap(
    `UPDATE public.komting_assignments SET status='INACTIVE',ended_at=clock_timestamp(),ended_by='${actor}' WHERE user_id=(SELECT komting_id FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='race_assignment'));`,
    lateCall("race_assignment")
  );
  if (races[1].code === 0 || !races[1].err.includes("KOMTING_ASSIGNMENT_REQUIRED"))
    throw Error("Assignment deactivation race bypassed");
  races = await overlap(
    `UPDATE public.bookings SET status='EXPIRED' WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='race_expiry_job') AND status='CONFIRMED';`,
    lateCall("race_expiry_job")
  );
  if (races.some((r) => r.code !== 0)) throw Error("Expiry job interleave failed");
  console.log("PASS: assignment and expiry state rechecked after row locks");
  const current = sql(
    "SELECT booking_id FROM public.local_late_cases WHERE label='race_new_booking';"
  ).trim();
  const otherUser = sql(
    "SELECT komting_id FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='race_booking_other');"
  ).trim();
  const projector = sql(`SELECT projector_id FROM public.bookings WHERE id='${current}';`).trim();
  const createBooking = `SELECT public.rpc_komting_create_booking('${otherUser}','${projector}',(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date,((clock_timestamp()+interval '5 minutes') AT TIME ZONE 'Asia/Jakarta')::time,clock_timestamp()+interval '20 minutes','{"closes_at":"23:59:59"}'::jsonb,clock_timestamp(),clock_timestamp()+interval '15 minutes',repeat('d',64),clock_timestamp()+interval '15 minutes','req_booking_race');`;
  races = await overlap(createBooking, lateCall("race_new_booking"));
  if (races[0].code !== 0 || races[1].code === 0 || !races[1].err.includes("BOOKING_CONFLICT"))
    throw Error("Released expired-slot overlap not rejected: " + races.map((r) => r.err).join(""));
  console.log("PASS: booking creation and late pickup share projector lock");
  // A normal pickup queued across its deadline must not consume an expired QR.
  const normalId = sql(
    "SELECT booking_id FROM public.local_late_cases WHERE label='race_normal';"
  ).trim();
  const normalHash = sql(
    "SELECT token_hash FROM public.qr_tokens WHERE booking_id='" + normalId + "';"
  ).trim();
  // The existing fixture is already late: normal RPC must fail without writing, then late RPC succeeds.
  const normalResult = await asyncSql(
    `SELECT public.rpc_staff_confirm_pickup('${normalId}','${actor}','${normalHash}','KOMTING');`
  );
  if (normalResult.code === 0 || !normalResult.err.includes("QR_EXPIRED"))
    throw Error("Normal pickup bypassed expiry");
  const lateNormal = await asyncSql(lateCall("race_normal"));
  if (lateNormal.code !== 0) throw Error(lateNormal.err);
  console.log("PASS: normal expired pickup denied; explicit late action succeeds once");
  const concurrentId = sql(
    "SELECT booking_id FROM public.local_late_cases WHERE label='concurrent_normal';"
  ).trim();
  const concurrentHash = sql(
    `SELECT token_hash FROM public.qr_tokens WHERE booking_id='${concurrentId}';`
  ).trim();
  const together = await overlap(
    `UPDATE public.bookings SET pickup_window_end_at=clock_timestamp()+interval '0.5 seconds' WHERE id='${concurrentId}';`,
    [
      `SELECT public.rpc_staff_confirm_pickup('${concurrentId}','${actor}','${concurrentHash}','KOMTING');`,
      lateCall("concurrent_normal"),
    ]
  );
  if (
    together[1].code === 0 ||
    together[2].code !== 0 ||
    !/(QR_EXPIRED|BOOKING_NOT_CONFIRMED)/.test(together[1].err)
  )
    throw Error(
      "Normal/late concurrent boundary not serialized: " + together.map((r) => r.err).join("")
    );
  if (sql(`SELECT count(*) FROM public.loans WHERE booking_id='${concurrentId}';`).trim() !== "1")
    throw Error("Normal/late race duplicated loan");
  races = await overlap(
    lateCall("expiry_late_first"),
    "UPDATE public.bookings SET status='EXPIRED' WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='expiry_late_first') AND status='CONFIRMED';"
  );
  if (
    races.some((r) => r.code !== 0) ||
    sql(
      "SELECT status FROM public.bookings WHERE id=(SELECT booking_id FROM public.local_late_cases WHERE label='expiry_late_first');"
    ).trim() !== "FULFILLED"
  )
    throw Error("Expiry overwrote fulfilled booking");
  console.log("PASS: simultaneous normal/late across deadline and expiry worker after late commit");

  for (const [label, table] of [
    ["rollback_audit", "audit_logs"],
    ["rollback_outbox", "email_outbox"],
    ["rollback_cache", "idempotency_records"],
  ]) {
    const before = sql(
      "SELECT jsonb_build_array((SELECT count(*) FROM public.loans),(SELECT count(*) FROM public.late_pickup_authorizations),(SELECT count(*) FROM public.audit_logs),(SELECT count(*) FROM public.email_outbox),(SELECT count(*) FROM public.idempotency_records));"
    ).trim();
    sql(
      `CREATE OR REPLACE FUNCTION public.local_late_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'INJECTED_LATE_FAILURE';END $$; CREATE TRIGGER local_late_fault BEFORE INSERT ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.local_late_reject();`
    );
    const failed = await asyncSql(lateCall(label));
    sql(`DROP TRIGGER local_late_fault ON public.${table};`);
    if (failed.code === 0 || !failed.err.includes("INJECTED_LATE_FAILURE"))
      throw Error("Failure injection not exercised");
    const after = sql(
      "SELECT jsonb_build_array((SELECT count(*) FROM public.loans),(SELECT count(*) FROM public.late_pickup_authorizations),(SELECT count(*) FROM public.audit_logs),(SELECT count(*) FROM public.email_outbox),(SELECT count(*) FROM public.idempotency_records));"
    ).trim();
    if (before !== after) throw Error("Partial late mutation after " + table + " failure");
    if (
      sql(
        `SELECT b.status='CONFIRMED' AND q.pickup_used_at IS NULL AND p.physical_status='AVAILABLE' FROM public.bookings b JOIN public.qr_tokens q ON q.booking_id=b.id JOIN public.projectors p ON p.id=b.projector_id WHERE b.id=(SELECT booking_id FROM public.local_late_cases WHERE label='${label}');`
      ).trim() !== "t"
    )
      throw Error("Rollback left changed booking/QR/unit");
  }
  console.log(
    "PASS: audit/outbox/cache failure rolls back authorization, loan, QR, booking and unit"
  );
  const previewSql = `SELECT public.rpc_admin_late_pickup_preview('${current}','${actor}',encode(sha256(convert_to('race_new_booking','UTF8')),'hex'));`;
  const readOnly = await asyncSql("BEGIN READ ONLY;" + previewSql + "ROLLBACK;");
  if (readOnly.code !== 0) throw Error("Preview wrote data");
  const client = await asyncSql(`SET ROLE anon;${previewSql}`);
  if (client.code === 0 || !client.err.includes("permission denied"))
    throw Error("Anon RPC unexpectedly available");
  console.log("PASS: READ ONLY transaction preview and real anon EXECUTE denial");
  const serviceId = sql(
    "SELECT booking_id FROM public.local_late_cases WHERE label='service_role_rpc';"
  ).trim();
  const service = await asyncSql(
    `SET ROLE service_role; SELECT public.rpc_admin_late_pickup('${serviceId}','${actor}',encode(sha256(convert_to('service_role_rpc','UTF8')),'hex'),'Service role authorized call.',true,'KOMTING',NULL,NULL,'service_role_01','req_role');`
  );
  if (service.code !== 0) throw Error("Actual service-role RPC failed: " + service.err);
  const direct = await asyncSql(
    "SET ROLE service_role; INSERT INTO public.late_pickup_authorizations DEFAULT VALUES;"
  );
  if (direct.code === 0 || !direct.err.includes("permission denied"))
    throw Error("Service role can forge authorization rows");
  console.log("PASS: actual service-role RPC works while direct authorization INSERT is denied");
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
