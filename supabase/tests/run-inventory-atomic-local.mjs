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
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm027-")),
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
const prefix = "SET pinjam.local_regression='isolated_027';\n";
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
  const fingerprint = (tables) => `SELECT jsonb_object_agg(tab,digest ORDER BY tab) FROM (
   SELECT tab,(xpath('/row/hash/text()',query_to_xml(format('SELECT md5(coalesce(string_agg(to_jsonb(t)::text,chr(10) ORDER BY id),%L)) AS hash FROM public.%I t','',tab),false,true,'')))[1]::text digest
   FROM unnest(ARRAY[${tables.map((t) => "'" + t + "'").join(",")}]) AS tab) t`;
  const protectedTables = [
    "bookings",
    "loans",
    "return_inspections",
    "maintenance_records",
    "qr_tokens",
    "email_outbox",
    "idempotency_records",
  ];
  const allTables = ["users", "projectors", "audit_logs", ...protectedTables];
  const before = sql(fingerprint(allTables));
  if (dependencies) {
    if (!path.isAbsolute(dependencies)) throw Error("Reviewed dependency folder must be absolute");
    const reviewed = {
      "20261126000025_komting_self_registration.sql":
        "ec724837fd30f2c74b64b9952c6018622d1d1a212b603f6aa1ac4e5b64efc9ec",
      "20261126000026_atomic_projector_maintenance.sql":
        "5d100ca23c98af862cf20458e92a9b4c5e1f2c64da0ae8fa116040d46bd6912c",
    };
    sql("CREATE TABLE auth.users(id UUID PRIMARY KEY,email TEXT,email_confirmed_at TIMESTAMPTZ);");
    for (const [name, sha] of Object.entries(reviewed)) {
      const file = path.join(dependencies, name);
      if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== sha)
        throw Error("Reviewed dependency checksum mismatch");
      run("psql", [...args, "-f", file]);
    }
  }
  run("psql", [
    ...args,
    "-f",
    path.join(repo, "supabase/migrations/20261126000027_atomic_inventory_audit.sql"),
  ]);
  if (sql(fingerprint(allTables)) !== before) throw Error("DDL rewrote baseline data");
  console.log(
    "PASS: populated024 plus reviewed dependencies and027; baseline fingerprints unchanged"
  );
  const protectedBefore = sql(fingerprint(protectedTables));
  sql(fs.readFileSync(path.join(repo, "supabase/tests/inventory-atomic-regression.sql"), "utf8"));
  const a = "11111111-1111-4111-8111-111111111111",
    other = "11111111-1111-4111-8111-111111111115";
  const duplicate = await Promise.all(
    [a, other].map((actor) =>
      asyncSql(
        `SELECT public.rpc_admin_create_projector('${actor}','RACE-ASSET','Race',NULL,NULL,'race-create')`
      )
    )
  );
  if (
    duplicate.filter((r) => r.code === 0).length !== 1 ||
    !duplicate.some((r) => r.err.includes("uq_projectors_asset_code_lower"))
  )
    throw Error("Duplicate creation was not fenced");
  if (
    sql(
      "SELECT count(*) FROM public.audit_logs WHERE action='PROJECTOR_CREATED' AND after_data->>'asset_code'='RACE-ASSET'"
    ).trim() !== "1"
  )
    throw Error("Duplicate create audit");
  const p = sql(
    `SELECT public.rpc_admin_create_projector('${a}','RACE-EDIT','Seed',NULL,NULL,'seed')->>'id'`
  ).trim();
  const updates = await Promise.all([
    asyncSql(
      `SELECT public.rpc_admin_update_projector('${p}','${a}','{"name":"Concurrent name"}','race-name')`
    ),
    asyncSql(
      `SELECT public.rpc_admin_update_projector('${p}','${other}','{"brand":"Concurrent brand"}','race-brand')`
    ),
  ]);
  if (updates.some((r) => r.code !== 0)) throw Error("Concurrent edits failed");
  if (
    sql(
      `SELECT name='Concurrent name' AND brand='Concurrent brand' FROM public.projectors WHERE id='${p}'`
    ).trim() !== "t"
  )
    throw Error("Disjoint patch fields lost");
  const chain =
    sql(`SELECT EXISTS(SELECT 1 FROM public.audit_logs a JOIN public.audit_logs b ON b.before_data=a.after_data AND b.id<>a.id
    WHERE a.entity_id='${p}' AND b.entity_id='${p}' AND a.action='PROJECTOR_UPDATED' AND b.action='PROJECTOR_UPDATED'
    AND a.before_data=jsonb_build_object('name','Seed','brand',NULL,'model',NULL)
    AND b.after_data=jsonb_build_object('name','Concurrent name','brand','Concurrent brand','model',NULL))`).trim();
  if (chain !== "t") throw Error("Audit before/after is stale");
  // Role/status is checked after the actor row lock wait, not from caller metadata.
  const disable = asyncSql(
    `SET application_name='inventory-actor-lock';BEGIN;UPDATE public.users SET account_status='INACTIVE' WHERE id='${other}';SELECT pg_sleep(2);COMMIT;`
  );
  await waitForSleeper("inventory-actor-lock");
  const denied = await asyncSql(
    `SELECT public.rpc_admin_update_projector('${p}','${other}','{"model":"Must not persist"}','stale-actor')`
  );
  const disabled = await disable;
  if (disabled.code !== 0 || denied.code === 0 || !denied.err.includes("FORBIDDEN"))
    throw Error("Stale ADMIN bypassed row lock recheck");
  if (sql(`SELECT model IS NULL FROM public.projectors WHERE id='${p}'`).trim() !== "t")
    throw Error("Unauthorized edit persisted");
  if (sql(fingerprint(protectedTables)) !== protectedBefore)
    throw Error("Inventory changed transaction/QR/inspection/maintenance/outbox/idempotency data");
  console.log(
    "PASS: create/edit, audit-fault rollback, observations, metadata-only state, ACL and role checks"
  );
  console.log(
    "PASS: concurrent duplicate assets, disjoint patches with serial audit chain, stale ADMIN after row lock wait"
  );
  console.log(
    "PASS: booking/loan/QR/inspection/maintenance/outbox/idempotency fingerprints unchanged"
  );
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
  fs.rmSync(work, { recursive: true, force: true });
}
