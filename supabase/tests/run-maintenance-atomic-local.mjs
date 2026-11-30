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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm026-")),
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
const prefix = "SET pinjam.local_regression='isolated_026';\n";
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
async function waitForSleeper(name) {
  const until = Date.now() + 4000;
  while (Date.now() < until) {
    if (
      sql(
        `SELECT count(*) FROM pg_stat_activity WHERE application_name='${name}' AND wait_event='PgSleep'`
      ).trim() === "1"
    )
      return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error("Race test lock barrier was not reached");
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

  const baseline = fs
    .readdirSync(path.join(repo, "supabase/migrations"))
    .filter((f) => /^202611260000\d{2}_.*\.sql$/.test(f) && Number(f.slice(12, 14)) <= 24)
    .sort();
  if (baseline.length !== 24) throw Error("Expected baseline001-024");
  for (const f of baseline) run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
  // Registration025 is independent; include it when present after integration.
  const registration = fs
    .readdirSync(path.join(repo, "supabase/migrations"))
    .filter((f) => f.startsWith("20261126000025_"));
  if (registration.length) {
    sql("CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ);");
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", registration[0])]);
  }
  const core = fs.readFileSync(
    path.join(repo, "supabase/tests/admin-corrections-regression.sql"),
    "utf8"
  );
  sql(
    "SET pinjam.local_regression='isolated_019';" +
      core.slice(0, core.indexOf("CREATE FUNCTION pg_temp.assert_true"))
  );
  const fingerprint = `SELECT jsonb_object_agg(tab,digest ORDER BY tab) FROM (
    SELECT tab,(xpath('/row/hash/text()',query_to_xml(format('SELECT md5(coalesce(string_agg(to_jsonb(t)::text,chr(10) ORDER BY id),%L)) AS hash FROM public.%I t','',tab),false,true,'')))[1]::text digest
    FROM unnest(ARRAY['users','projectors','bookings','loans','return_inspections','maintenance_records','audit_logs','email_outbox','qr_tokens','idempotency_records']) AS tab) t`;
  const before = sql(fingerprint);
  run("psql", [
    ...args,
    "-f",
    path.join(repo, "supabase/migrations/20261126000026_atomic_projector_maintenance.sql"),
  ]);
  if (sql(fingerprint) !== before) throw Error("Migration026 rewrote populated baseline data");
  console.log("PASS: migration026 applied over populated024; ten table fingerprints unchanged");
  sql(fs.readFileSync(path.join(repo, "supabase/tests/maintenance-atomic-regression.sql"), "utf8"));
  console.log(
    "PASS: maintenance start/complete, cancellation/QR, audit/outbox rollback, return and ACL regressions"
  );
  // concurrent start: projector lock serializes; exactly one record/event.
  const p = sql(
    "INSERT INTO public.projectors(asset_code,name) VALUES('RACE-START','Concurrent start') RETURNING id"
  ).trim();
  const staff = "11111111-1111-4111-8111-111111111112";
  const start = `SELECT public.rpc_staff_start_maintenance('${p}','${staff}','Concurrent start reason',NULL,'race',0)`;
  const pair = await Promise.all([asyncSql(start), asyncSql(start)]);
  if (
    pair.filter((r) => r.code === 0).length !== 1 ||
    !pair.some((r) => r.err.includes("MAINTENANCE_ALREADY_ACTIVE"))
  )
    throw Error("Concurrent start not serialized");
  // Hold a pickup's booking lock and then request the projector. The maintenance
  // helper must fail NOWAIT; pickup then proceeds, with no cancellation committed.
  const b = sql("SELECT public.local_maintenance_booking('race-pickup',NULL,true)").trim();
  const first = asyncSql(
    `SET application_name='maintenance-pickup-race';BEGIN;SELECT 1 FROM public.bookings WHERE id='${b}' FOR UPDATE;SELECT pg_sleep(2);SELECT public.rpc_staff_confirm_pickup('${b}','${staff}',encode(sha256(convert_to('race-pickup','UTF8')),'hex'),'KOMTING');COMMIT;`
  );
  await waitForSleeper("maintenance-pickup-race");
  const second = await asyncSql(
    `SELECT public.rpc_staff_start_maintenance((SELECT projector_id FROM public.bookings WHERE id='${b}'),'${staff}','Concurrent pickup reason',NULL,'race',0)`
  );
  const picked = await first;
  if (second.code === 0 || !second.err.includes("could not obtain lock") || picked.code !== 0)
    throw Error("Pickup versus maintenance rollback failed");
  if (sql(`SELECT status FROM public.bookings WHERE id='${b}'`).trim() !== "FULFILLED")
    throw Error("Worker overwrote fulfilled pickup");
  console.log(
    "PASS: concurrent starts, maintenance versus normal pickup NOWAIT rollback; FULFILLED preserved"
  );
  const rb = sql("SELECT public.local_maintenance_booking('race-return',NULL,true)").trim();
  const loan = sql(
    `SELECT public.rpc_staff_confirm_pickup('${rb}','${staff}',encode(sha256(convert_to('race-return','UTF8')),'hex'),'KOMTING')->'loan'->>'id'`
  ).trim();
  const future = sql(
    `SELECT public.local_maintenance_booking('race-return-future',(SELECT projector_id FROM public.bookings WHERE id='${rb}'),true)`
  ).trim();
  const pickup = asyncSql(
    `SET application_name='maintenance-return-race';BEGIN;SELECT 1 FROM public.bookings WHERE id='${future}' FOR UPDATE;SELECT pg_sleep(2);SELECT public.rpc_staff_confirm_pickup('${future}','${staff}',encode(sha256(convert_to('race-return-future','UTF8')),'hex'),'KOMTING');COMMIT;`
  );
  await waitForSleeper("maintenance-return-race");
  const returned = await asyncSql(
    `SELECT public.rpc_staff_confirm_return('${loan}','${staff}',encode(sha256(convert_to('race-return','UTF8')),'hex'),'KOMTING',NULL,'NORMAL','COMPLETE','MAINTENANCE')`
  );
  const refusedPickup = await pickup;
  if (
    returned.code === 0 ||
    !returned.err.includes("could not obtain lock") ||
    refusedPickup.code === 0 ||
    !refusedPickup.err.includes("PROJECTOR_NOT_AVAILABLE")
  )
    throw Error("Return versus pending pickup did not fail safely");
  if (sql(`SELECT status FROM public.loans WHERE id='${loan}'`).trim() !== "ACTIVE")
    throw Error("Ambiguous return committed partial state");
  sql(
    `SELECT public.rpc_staff_confirm_return('${loan}','${staff}',encode(sha256(convert_to('race-return','UTF8')),'hex'),'KOMTING',NULL,'NORMAL','COMPLETE','MAINTENANCE')`
  );
  if (sql(`SELECT status FROM public.bookings WHERE id='${future}'`).trim() !== "CANCELLED")
    throw Error("Retry after proven rollback failed");
  console.log("PASS: return MAINTENANCE versus pending pickup rollback and explicit safe retry");
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
