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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm-return-")),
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
const prefix = "SET pinjam.local_regression='isolated_return';\n";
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
  for (const f of files.slice(18))
    run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
  const claim = (
    route,
    key
  ) => `INSERT INTO public.idempotency_records(actor_user_id,route_or_operation,idempotency_key,request_hash,status,response_status,response_body,expires_at)
    VALUES(NULL,'${route}','${key}','local-test-hash','IN_PROGRESS',NULL,NULL,'9999-12-31T00:00Z')
    ON CONFLICT DO NOTHING RETURNING id;`;
  for (const route of ["POST /api/v1/staff/loans/test/return", "RETURN_LOAN:test"]) {
    const pair = await Promise.all([
      asyncSql(claim(route, "return_test_01")),
      asyncSql(claim(route, "return_test_01")),
    ]);
    if (pair.some((x) => x.code !== 0) || pair.filter((x) => x.out.trim()).length !== 1)
      throw Error("Reservation must have exactly one owner");
  }
  console.log(
    "PASS: real PostgreSQL unique-index concurrency for request and SYSTEM/NULL loan fence"
  );
  const complete =
    sql(`UPDATE public.idempotency_records SET status='COMPLETED',response_status=200,response_body='{"data":{"loan":{"status":"RETURNED"}}}'
    WHERE route_or_operation='POST /api/v1/staff/loans/test/return' AND status='IN_PROGRESS' RETURNING status;
    SELECT status FROM public.idempotency_records WHERE route_or_operation='POST /api/v1/staff/loans/test/return';`);
  if (complete.trim() !== "COMPLETED\nCOMPLETED")
    throw Error("Response completion and replay read failed");
  console.log("PASS: existing IN_PROGRESS consistency constraint and completed replay record");
  const invalid =
    await asyncSql(`INSERT INTO public.idempotency_records(actor_user_id,route_or_operation,idempotency_key,request_hash,status,response_status,response_body,expires_at)
    VALUES(NULL,'local-invalid','return_test_02','hash','IN_PROGRESS',200,'{}','9999-12-31T00:00Z');`);
  if (invalid.code === 0 || !invalid.err.includes("chk_idempotency_status_consistency"))
    throw Error("Invalid partial cache accepted");
  console.log("PASS: invalid partial completion rejected by the actual schema");
  // The transport/store tests above do not pretend to exercise the domain RPC.
  // Here the existing 020 RPC runs on the full schema through 024, with real rows.
  sql(`INSERT INTO public.qr_tokens(booking_id,loan_id,token_hash,scope,expires_at,pickup_used_at)
    VALUES('33333333-3333-4333-8333-333333333331','44444444-4444-4444-8444-444444444441',repeat('a',64),'PICKUP_AND_RETURN',clock_timestamp()+interval '1 hour',clock_timestamp());`);
  const ret = `SELECT public.rpc_staff_confirm_return('44444444-4444-4444-8444-444444444441',
    '11111111-1111-4111-8111-111111111112',repeat('a',64),'KOMTING');`;
  const pair = await Promise.all([asyncSql(ret), asyncSql(ret)]);
  if (
    pair.filter((x) => x.code === 0).length !== 1 ||
    !pair.some((x) => x.err.includes("LOAN_NOT_ACTIVE"))
  )
    throw Error("Return concurrency failed");
  const counts =
    sql(`SELECT (SELECT count(*) FROM public.return_inspections WHERE loan_id='44444444-4444-4444-8444-444444444441'),
    (SELECT count(*) FROM public.loan_fines WHERE loan_id='44444444-4444-4444-8444-444444444441'),
    (SELECT status FROM public.loans WHERE id='44444444-4444-4444-8444-444444444441');`).trim();
  if (counts !== "1|1|RETURNED") throw Error("Return created duplicate domain rows");
  const auditBefore = sql("SELECT count(*) FROM public.audit_logs").trim();
  const rejected = await asyncSql(ret);
  if (rejected.code === 0 || sql("SELECT count(*) FROM public.audit_logs").trim() !== auditBefore)
    throw Error("Rejected return changed audit");
  console.log(
    "PASS: real return RPC concurrency creates one inspection/fine, rejected replay adds no audit"
  );
  console.log("PASS_LOCAL_RETURN_POSTGRESQL_NOT_REMOTE_UAT");
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
