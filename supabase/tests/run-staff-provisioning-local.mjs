/**
 * Local PostgreSQL regression only. Never accepts PGHOST, DATABASE_URL, or any
 * Supabase connection. Requires a full local server installation (not libpq).
 * Does NOT invoke a migration runner or execute the migration file as a script:
 * the fixture compiles its table/ACL/RPC definitions into a fresh private cluster.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const candidates = [
  process.env.PINJAM_LOCAL_PG_BIN,
  "/opt/homebrew/opt/postgresql@18/bin",
  "/opt/homebrew/opt/postgresql@17/bin",
  "/opt/homebrew/opt/postgresql@16/bin",
  "/opt/homebrew/opt/libpq/bin",
  "/usr/lib/postgresql/17/bin",
  "/usr/lib/postgresql/16/bin",
  "/Applications/Postgres.app/Contents/Versions/latest/bin",
  ...(process.env.PATH ?? "").split(path.delimiter),
].filter(Boolean);
const bin = candidates.find((dir) =>
  ["postgres", "initdb", "pg_ctl", "psql"].every((name) => fs.existsSync(path.join(dir, name)))
);
if (!bin) {
  process.stdout.write(
    "NOT TESTED: no complete local PostgreSQL server installation (postgres/initdb/pg_ctl/psql). No database connection attempted.\n"
  );
  process.exit(77);
}
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pjm018-"));
const data = path.join(work, "data"),
  socket = path.join(work, "sock");
fs.mkdirSync(socket);
// Minimal child environment: no live connection settings, secrets or psql startup.
const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" };
const pgArgs = [
  "-X",
  "-w",
  "-h",
  socket,
  "-p",
  "55432",
  "-U",
  "pinjam_local",
  "-d",
  "postgres",
  "-v",
  "ON_ERROR_STOP=1",
  "-qAt",
];
function run(name, args, input) {
  const r = spawnSync(path.join(bin, name), args, { env, input, encoding: "utf8", timeout: 20000 });
  if (r.error || r.status !== 0) throw new Error(`${name} failed: ${r.error?.message ?? r.stderr}`);
  return r.stdout;
}
function sql(text) {
  return run("psql", pgArgs, text);
}
function requireMatch(text, re) {
  const result = text.match(re)?.[0];
  if (!result) throw Error("Draft structure changed; review local fixture extraction");
  return result;
}
let started = false;
try {
  run("initdb", ["-D", data, "--auth=trust", "--no-locale", "-U", "pinjam_local"]);
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    path.join(work, "postgres.log"),
    "-o",
    `-c listen_addresses='' -c unix_socket_directories='${socket}' -p 55432`,
    "-w",
    "-t",
    "10",
    "start",
  ]);
  started = true;
  const draft = fs.readFileSync(
    path.join(repo, "supabase/migrations/20261126000018_staff_invitation_provisioning.sql"),
    "utf8"
  );
  const table = requireMatch(
    draft,
    /CREATE TABLE public\.staff_provisioning_operations \([\s\S]*?\n\);/
  );
  const acl = requireMatch(
    draft,
    /ALTER TABLE public\.staff_provisioning_operations ENABLE ROW LEVEL SECURITY;[\s\S]*?GRANT SELECT,INSERT,UPDATE ON public\.staff_provisioning_operations TO service_role;/
  );
  const rpc = requireMatch(
    draft,
    /CREATE FUNCTION public\.rpc_staff_provisioning\([\s\S]*?\n\$\$;/
  );
  const execAcl = requireMatch(
    draft,
    /REVOKE ALL ON FUNCTION public\.rpc_staff_provisioning[\s\S]*?TO service_role;/
  );
  sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE public.users(id uuid PRIMARY KEY, email text UNIQUE, full_name text, role text, account_status text, auth_provider_user_id text);
    CREATE TABLE public.audit_logs(id bigint GENERATED ALWAYS AS IDENTITY,actor_user_id uuid REFERENCES public.users,actor_role text,actor_source text,action text,entity_type text,entity_id text,before_data jsonb,after_data jsonb,request_id text);
    -- Reproduce 011 defaults to prove the explicit REVOKE removes excess rights.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
    ${table}\n${acl}\n${rpc}\n${execAcl}
    INSERT INTO public.users VALUES ('11111111-1111-4111-8111-111111111111','admin@local.invalid','Admin','ADMIN','ACTIVE',NULL),('22222222-2222-4222-8222-222222222222','staff@local.invalid','Staff','STAFF','PENDING_VERIFICATION',NULL);
    INSERT INTO public.staff_provisioning_operations(id,actor_user_id,idempotency_key,request_hash,email,full_name,user_id,auth_user_id)
      VALUES('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','local-key-123','hash','staff@local.invalid','Staff','22222222-2222-4222-8222-222222222222','66666666-6666-4666-8666-666666666666');`);
  sql(
    "SET pinjam.local_regression='isolated_018';\n" +
      fs.readFileSync(
        path.join(repo, "supabase/tests/staff-provisioning-lease-regression.sql"),
        "utf8"
      )
  );
  process.stdout.write(
    "PASS: 35 actual RPC lease cases + ACTIVE NULL rejection + table/RPC privileges\n"
  );

  const op = "33333333-3333-4333-8333-333333333333",
    user = "22222222-2222-4222-8222-222222222222",
    admin = "11111111-1111-4111-8111-111111111111",
    lease = "44444444-4444-4444-8444-444444444444";
  async function queued(target, action) {
    sql(`UPDATE public.users SET account_status='PENDING_VERIFICATION' WHERE id='${user}';
      UPDATE public.staff_provisioning_operations SET status='ACCEPTED',lease_id='${lease}',lease_until=clock_timestamp()+interval '1 second',grant_hash=repeat('a',64),grant_expires_at=clock_timestamp()+interval '15 minutes' WHERE id='${op}';`);
    const holder = spawn(path.join(bin, "psql"), pgArgs, { env, stdio: ["pipe", "pipe", "pipe"] });
    let output = "",
      stderr = "";
    const closed = new Promise((resolve, reject) => {
      holder.once("error", reject);
      holder.once("close", (code) => (code === 0 ? resolve() : reject(Error(stderr))));
    });
    void closed.catch(() => {});
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Local lock holder not ready")), 5000);
        holder.stdout.on("data", (bytes) => {
          output += bytes;
          if (output.includes("LOCK_HELD")) {
            clearTimeout(timer);
            resolve();
          }
        });
        holder.stderr.on("data", (bytes) => {
          stderr += bytes;
        });
        holder.once("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
        const tableName = target === "operation" ? "staff_provisioning_operations" : "users";
        holder.stdin.end(
          `BEGIN; SELECT id FROM public.${tableName} WHERE id='${target === "operation" ? op : user}' FOR UPDATE;\n\\echo LOCK_HELD\nSELECT pg_sleep(2); COMMIT;\n`
        );
      });
      if (
        sql(
          `SELECT lease_until > clock_timestamp() FROM public.staff_provisioning_operations WHERE id='${op}';`
        ).trim() !== "t"
      )
        throw Error("Fixture lease expired before the queued request started");
      const waitingSince = Date.now();
      const result = spawnSync(path.join(bin, "psql"), pgArgs, {
        env,
        encoding: "utf8",
        timeout: 10000,
        input: `SELECT public.rpc_staff_provisioning('${action}','${admin}','${op}',NULL,jsonb_build_object('grant_hash',repeat('a',64)),'${lease}','req_local_queue');`,
      });
      if (Date.now() - waitingSince < 750)
        throw Error("Fixture did not produce an actual lock wait");
      if (action === "complete") {
        if (result.status === 0 || !result.stderr.includes("PINJAM_STAFF:IN_PROGRESS"))
          throw Error("Expired queued completion was not rejected");
        if (
          sql(`SELECT account_status FROM public.users WHERE id='${user}';`).trim() !==
          "PENDING_VERIFICATION"
        )
          throw Error("Queued completion activated account");
      } else {
        if (result.error || result.status !== 0)
          throw Error(result.error?.message ?? result.stderr);
        if (
          sql(
            `SELECT lease_until > clock_timestamp()+interval '179 seconds' FROM public.staff_provisioning_operations WHERE id='${op}';`
          ).trim() !== "t"
        )
          throw Error("Lease lifetime was shortened by lock wait");
      }
      await closed;
      process.stdout.write(`PASS: ${action} after ${target} lock wait\n`);
    } finally {
      if (holder.exitCode === null) holder.kill("SIGTERM");
      await closed.catch(() => {});
    }
  }
  await queued("operation", "complete");
  await queued("profile", "complete");
  await queued("operation", "claim");
  await queued("profile", "claim_complete");
} finally {
  if (started || fs.existsSync(path.join(data, "postmaster.pid")))
    run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"]);
  fs.rmSync(work, { recursive: true, force: true }); // only the directory created above
}
