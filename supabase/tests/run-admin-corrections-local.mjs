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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm019-")),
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
const prefix = "SET pinjam.local_regression='isolated_019';\n";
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
    .filter((f) => /^202611260000\d{2}_.*\.sql$/.test(f) && Number(f.slice(12,14))<=19)
    .sort();
  if (files.length !== 19 || files.some((f, i) => Number(f.slice(12, 14)) !== i + 1))
    throw Error("Expected reviewed 001-019 migration set only");
  for (const f of files) run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
  // This is real full local schema/constraints; auth.uid is a stub, no remote Auth.
  const out = sql(
    fs.readFileSync(path.join(repo, "supabase/tests/admin-corrections-regression.sql"), "utf8")
  );
  if (!out.includes("PASS_SQL_CORE")) throw Error("Core regression did not finish");
  console.log("PASS: real SQL guards, audit, replay, rollback, lifecycle and privileges");
  // Explicit stdout barrier proves the first RPC has executed while its transaction remains open.
  async function overlap(firstCall, secondCall) {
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
      prefix + "BEGIN;" + firstCall + "\n\\echo HOLDING_KEY_LOCK\nSELECT pg_sleep(1.5); COMMIT;\n"
    );
    try {
      await ready;
      const since = Date.now();
      const other = await asyncSql(secondCall);
      if (Date.now() - since < 500) throw Error("No real lock wait observed");
      return [await done, other];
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
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
