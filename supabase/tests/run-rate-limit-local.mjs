// Fresh local PostgreSQL cluster ONLY. Never accepts a database URL or live env.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
const dependencies =
  process.argv.length === 4 && process.argv[2] === "--with-reviewed-dependencies"
    ? process.argv[3]
    : null;
if (process.argv.length !== 2 && !dependencies)
  throw Error("Only optional --with-reviewed-dependencies directory is accepted; no database URLs");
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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm028-")),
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
const prefix = "SET pinjam.local_regression='isolated_028';\n";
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
  throw Error("Local lock barrier was not reached");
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
  if (baseline.length !== 24) throw Error("Expected001-024");
  for (const f of baseline) run("psql", [...args, "-f", path.join(repo, "supabase/migrations", f)]);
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
   FROM unnest(ARRAY['users','projectors','bookings','loans','return_inspections','maintenance_records','qr_tokens','audit_logs','email_outbox','idempotency_records']) AS tab) t`;
  const before = sql(fingerprint);
  if (dependencies) {
    if (!path.isAbsolute(dependencies)) throw Error("Reviewed dependency folder must be absolute");
    const reviewed = {
      "20261126000025_komting_self_registration.sql":
        "ec724837fd30f2c74b64b9952c6018622d1d1a212b603f6aa1ac4e5b64efc9ec",
      "20261126000026_atomic_projector_maintenance.sql":
        "5d100ca23c98af862cf20458e92a9b4c5e1f2c64da0ae8fa116040d46bd6912c",
      "20261126000027_atomic_inventory_audit.sql":
        "55510c320c886c730c48a1b6e385c4e2026bfe94e3b874c5e0f045bea591631f",
    };
    sql("CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ);");
    for (const [name, sha] of Object.entries(reviewed)) {
      const file = path.join(dependencies, name);
      if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== sha)
        throw Error("Dependency checksum mismatch");
      run("psql", [...args, "-f", file]);
    }
  }
  run("psql", [
    ...args,
    "-f",
    path.join(repo, "supabase/migrations/20261126000028_distributed_rate_limits.sql"),
  ]);
  if (sql(fingerprint) !== before) throw Error("Migration028 changed business baseline");
  sql(fs.readFileSync(path.join(repo, "supabase/tests/rate-limit-regression.sql"), "utf8"));
  // Concurrent TTL deletion must not leave an admitted request without a bucket.
  sql(
    "SELECT public.rpc_consume_rate_limits(ARRAY['login'],repeat('e',64));UPDATE public.rate_limit_buckets SET window_started_at=clock_timestamp()-interval '2 minutes',window_ends_at=clock_timestamp()-interval '1 minute' WHERE scope='login' AND subject_hash=repeat('e',64)"
  );
  const deleting = asyncSql(
    "SET application_name='rate-ttl-delete';BEGIN;DELETE FROM public.rate_limit_buckets WHERE scope='login' AND subject_hash=repeat('e',64);SELECT pg_sleep(1);COMMIT;"
  );
  await waitForSleeper("rate-ttl-delete");
  // Twenty independent clients share one database bucket: only ten may pass.
  const parallel = await Promise.all(
    Array.from({ length: 20 }, () =>
      asyncSql("SELECT public.rpc_consume_rate_limits(ARRAY['login'],repeat('e',64))->>'allowed'")
    )
  );
  if ((await deleting).code !== 0) throw Error("Concurrent TTL delete failed");
  if (
    parallel.some((r) => r.code !== 0) ||
    parallel.filter((r) => r.out.trim() === "true").length !== 10 ||
    parallel.filter((r) => r.out.trim() === "false").length !== 10
  )
    throw Error("Concurrent quota overshoot");
  if (
    sql(
      "SELECT request_count FROM public.rate_limit_buckets WHERE scope='login' AND subject_hash=repeat('e',64)"
    ).trim() !== "10"
  )
    throw Error("Counter not atomic");
  // Counter expires during a row lock wait: timestamp must be read after lock.
  sql(
    "SELECT public.rpc_consume_rate_limits(ARRAY['login'],repeat('f',64));UPDATE public.rate_limit_buckets SET request_count=10,window_ends_at=clock_timestamp()+interval '0.4 seconds' WHERE scope='login' AND subject_hash=repeat('f',64)"
  );
  const held = asyncSql(
    "SET application_name='rate-window-lock';BEGIN;SELECT 1 FROM public.rate_limit_buckets WHERE scope='login' AND subject_hash=repeat('f',64) FOR UPDATE;SELECT pg_sleep(1);COMMIT;"
  );
  await waitForSleeper("rate-window-lock");
  const resumed = await asyncSql(
    "SELECT public.rpc_consume_rate_limits(ARRAY['login'],repeat('f',64))->>'allowed'"
  );
  if ((await held).code !== 0 || resumed.code !== 0 || resumed.out.trim() !== "true")
    throw Error("Expiry during row lock wait not handled");
  // Reverse policy order from concurrent callers cannot deadlock or split consumption.
  const overlaps = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      asyncSql(
        `SELECT public.rpc_consume_rate_limits(ARRAY[${i % 2 ? "'staff_email','sensitive_mutation'" : "'sensitive_mutation','staff_email'"}],repeat('5',64))->>'allowed'`
      )
    )
  );
  if (
    overlaps.some((r) => r.code !== 0) ||
    overlaps.filter((r) => r.out.trim() === "true").length !== 3
  )
    throw Error("Overlapping quota concurrency failed");
  if (sql(fingerprint) !== before) throw Error("Limiter touched business records");
  console.log(
    "PASS: approved policies, boundary/reset/identity isolation, atomic multi-scope consumption, RLS/ACL and TTL cleanup"
  );
  console.log(
    "PASS:20 concurrent clients admit exactly10,12 overlapping clients admit3, expiry after lock wait"
  );
  console.log(
    "PASS: baseline business fingerprints unchanged through025-028 and counter operations"
  );
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
