import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fs from "node:fs";
import { NextRequest } from "next/server";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import type { PublicUserRow } from "@/lib/supabase/database.types";
import type { SessionDependencies } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { requireStaffOrAdmin } from "@/lib/auth/guards";
import { adminInvitationRequest, staffOnboardingRequest } from "@/lib/staff/staff-invitation-http";
import {
  inviteStaff,
  runProvisioning,
  acceptStaffInvitation,
  completeStaffOnboarding,
  safeOperation,
  grantHash,
  createInvitationAuthGateway,
  mapProvisioningDatabaseError,
  validateInvitation,
  invitationOrigin,
  staffError,
  type ProvisioningRepository,
  type StaffProvisioningOperation,
  type InvitationAuthGateway,
} from "@/lib/staff/staff-invitation-service";

process.env.STAFF_INVITATION_ORIGIN = "http://localhost:3000";

const actor = "11111111-1111-4111-8111-111111111111";
const base = {
  id: actor,
  auth_provider_user_id: actor,
  full_name: "Admin",
  email: "admin@example.test",
  role: "ADMIN" as const,
  account_status: "ACTIVE" as const,
  created_at: "2026-11-28T00:00:00Z",
  updated_at: "2026-11-28T00:00:00Z",
};
const context: AuthenticatedUserContext = {
  authUserId: actor,
  user: base,
  rawUser: base,
  komtingAssignment: null,
};
const payload = { full_name: "Petugas Baru", email: "new-staff@example.test" };
const clone = <T>(value: T): T => structuredClone(value);
function harness() {
  const operations = new Map<string, StaffProvisioningOperation>();
  const emails = new Set<string>();
  const authIds = new Set<string>();
  const invited = new Set<string>();
  const calls = { ensure: 0, creates: 0, sends: 0, passwords: 0 };
  const events: string[] = [];
  let failStage = "";
  let sendTimeout = false;
  let authFails = false;
  let passwordFails = false;
  const repo: ProvisioningRepository = {
    get: async (id) => clone(operations.get(id) ?? null),
    byGrant: async (hash) =>
      clone([...operations.values()].find((op) => op.grant_hash === hash) ?? null),
    list: async () => clone([...operations.values()]),
    async transition(action, args) {
      if (failStage === action) {
        failStage = "";
        throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
      }
      let op = operations.get(args.operation ?? "");
      if (action === "reserve") {
        op = [...operations.values()].find(
          (row) => row.actor_user_id === args.actor && row.idempotency_key === args.key
        );
        if (op) {
          if (op.request_hash !== args.data?.request_hash)
            throw staffError("IDEMPOTENCY_KEY_REUSED");
          return clone(op);
        }
        if (emails.has(args.data!.email!)) throw staffError("EMAIL_ALREADY_EXISTS");
        emails.add(args.data!.email!);
        op = {
          id: crypto.randomUUID(),
          user_id: crypto.randomUUID(),
          auth_user_id: crypto.randomUUID(),
          actor_user_id: args.actor!,
          idempotency_key: args.key!,
          request_hash: args.data!.request_hash!,
          full_name: args.data!.full_name!,
          email: args.data!.email!,
          status: "RESERVED",
          last_error: null,
          created_at: base.created_at,
          updated_at: base.updated_at,
          lease_id: null,
          lease_until: null,
          grant_hash: null,
          grant_expires_at: null,
        };
        operations.set(op.id, op);
      } else {
        if (!op) throw staffError("NOT_FOUND", 404);
        if (action === "claim" || action === "claim_complete") {
          if (op.lease_id) throw staffError("IN_PROGRESS");
          op.lease_id = args.lease!;
          if (args.data?.resend === "true") {
            op.grant_hash = null;
            op.grant_expires_at = null;
          }
        }
        if (action === "auth_ready") op.status = "AUTH_READY";
        if (action === "invited") {
          if (op.status !== "ACCEPTED") op.status = "INVITED";
          op.last_error = null;
          op.lease_id = null;
        }
        if (action === "failed") {
          op.last_error = args.data!.error as StaffProvisioningOperation["last_error"];
          op.lease_id = null;
        }
        if (action === "accept") {
          op.status = "ACCEPTED";
          op.grant_hash = args.data!.grant_hash!;
          op.grant_expires_at = new Date(Date.now() + 900000).toISOString();
          op.lease_id = null;
        }
        if (action === "release_complete") op.lease_id = null;
        if (action === "complete") {
          op.status = "ACTIVE";
          op.lease_id = null;
        }
      }
      events.push(action);
      return clone(op);
    },
  };
  const auth: InvitationAuthGateway = {
    async ensure(op) {
      calls.ensure++;
      if (authFails) throw Error("SECRET AUTH ERROR");
      if (!authIds.has(op.auth_user_id)) {
        authIds.add(op.auth_user_id);
        calls.creates++;
      }
    },
    async send(op, resend) {
      if (invited.has(op.auth_user_id) && !resend) return;
      invited.add(op.auth_user_id);
      calls.sends++;
      if (sendTimeout) {
        sendTimeout = false;
        throw Error("Timeout after email sent");
      }
    },
    async verify(hash) {
      if (hash === "expired-token-1234567890") throw staffError("INVITATION_INVALID", 401);
      const op = [...operations.values()][0]!;
      return { id: op.auth_user_id, operationId: op.id, invited: true };
    },
    async setPassword() {
      calls.passwords++;
      if (passwordFails) throw Error("SECRET PASSWORD ERROR");
    },
  };
  return {
    repo,
    auth,
    operations,
    emails,
    calls,
    events,
    setFail: (stage: string) => {
      failStage = stage;
    },
    timeoutSend: () => {
      sendTimeout = true;
    },
    failAuth: () => {
      authFails = true;
    },
    failPassword: () => {
      passwordFails = true;
    },
  };
}
async function ready(h: ReturnType<typeof harness>) {
  return inviteStaff(context, payload, "test-key-123", "req_test", h.repo, h.auth);
}
function session(user: PublicUserRow = base): SessionDependencies {
  return {
    createBearerClient: () => ({
      auth: {
        getUser: async () => ({ data: { user: { id: user.id, email: user.email } }, error: null }),
        signInWithPassword: async () => {
          throw Error("unexpected login");
        },
        signOut: async () => ({ error: null }),
      },
    }),
    userRepository: {
      findByAuthProviderUserId: async () => user,
      linkUnlinkedUserByEmail: async () => null,
      updateEmail: async () => null,
      findActiveKomtingAssignment: async () => null,
    },
  };
}
function req(path: string, data?: unknown) {
  return new NextRequest("http://localhost:3000/api/v1/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      Authorization: "Bearer local-test",
      "Idempotency-Key": "test-key-123",
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}

describe("STAFF invitations: local stub workflow", () => {
  it("ACTIVE ADMIN reserves a pending STAFF then sends an invitation; never activates early", async () => {
    const h = harness();
    const result = await ready(h);
    assert.equal(result.status, "INVITED");
    assert.equal(h.calls.creates, 1);
    assert.equal(h.calls.sends, 1);
    assert.equal(h.events.includes("complete"), false);
    assert.deepEqual(
      Object.keys(result).sort(),
      [
        "id",
        "user_id",
        "full_name",
        "email",
        "status",
        "last_error",
        "created_at",
        "updated_at",
      ].sort()
    );
  });
  it("rejects non-ADMIN/inactive ADMIN before reserve", async () => {
    for (const patch of [
      { role: "STAFF" as const },
      { role: "KOMTING" as const },
      { account_status: "INACTIVE" as const },
    ]) {
      const h = harness();
      const user = { ...base, ...patch };
      await assert.rejects(
        () =>
          inviteStaff(
            { ...context, user, rawUser: user },
            payload,
            "test-key-123",
            "req",
            h.repo,
            h.auth
          ),
        (e: unknown) => e instanceof AuthError && e.status === 403
      );
      assert.equal(h.operations.size, 0);
    }
  });
  it("rejects email duplicates including ADMIN and KOMTING profiles without changing them", async () => {
    for (const email of ["admin@example.test", "komting@example.test", payload.email]) {
      const h = harness();
      h.emails.add(email);
      await assert.rejects(
        () => inviteStaff(context, { ...payload, email }, "test-key-123", "req", h.repo, h.auth),
        (e: unknown) => e instanceof AuthError && e.code === "EMAIL_ALREADY_EXISTS"
      );
      assert.equal(h.calls.creates, 0);
    }
  });
  it("validates fields, names, email and mandatory key", async () => {
    for (const bad of [
      null,
      [],
      { ...payload, role: "ADMIN" },
      { ...payload, email: "bad" },
      { ...payload, full_name: "a" },
    ])
      assert.throws(() => validateInvitation(bad));
    assert.deepEqual(
      validateInvitation({ full_name: " Petugas Baru ", email: "NEW-STAFF@EXAMPLE.TEST" }),
      payload
    );
    const h = harness();
    for (const key of [null, "short", "bad key spaces"])
      await assert.rejects(() => inviteStaff(context, payload, key, "req", h.repo, h.auth));
    assert.equal(h.operations.size, 0);
  });
  it("same key replays; changed payload or another key for same email conflicts", async () => {
    const h = harness();
    const a = await ready(h);
    const b = await ready(h);
    assert.equal(a.id, b.id);
    assert.equal(h.calls.sends, 1);
    await assert.rejects(() =>
      inviteStaff(
        context,
        { ...payload, full_name: "Changed" },
        "test-key-123",
        "req",
        h.repo,
        h.auth
      )
    );
    await assert.rejects(() => inviteStaff(context, payload, "another-key", "req", h.repo, h.auth));
    assert.equal(h.calls.creates, 1);
  });
  it("concurrent requests share one reservation and one worker", async () => {
    const h = harness();
    const results = await Promise.allSettled([ready(h), ready(h)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(h.operations.size, 1);
    assert.equal(h.calls.creates, 1);
    assert.equal(h.calls.sends, 1);
  });
  it("Auth failure is recoverable and returns only a safe error code", async () => {
    const h = harness();
    h.failAuth();
    const result = await ready(h);
    assert.equal(result.status, "RESERVED");
    assert.equal(result.last_error, "AUTH_UNAVAILABLE");
    assert.equal(JSON.stringify(result).includes("SECRET"), false);
  });
  it("DB failure after Auth creation recovers the same Auth UUID", async () => {
    const h = harness();
    h.setFail("auth_ready");
    const first = await ready(h);
    assert.equal(first.last_error, "DATABASE_UNAVAILABLE");
    assert.equal(h.calls.creates, 1);
    const retried = await ready(h);
    assert.equal(retried.status, "INVITED");
    assert.equal(h.calls.creates, 1);
  });
  it("retry after an ambiguous email timeout does not resend automatically", async () => {
    const h = harness();
    h.timeoutSend();
    const a = await ready(h);
    assert.equal(a.last_error, "AUTH_UNAVAILABLE");
    const b = await ready(h);
    assert.equal(b.status, "INVITED");
    assert.equal(h.calls.sends, 1);
  });
  it("rejects expired invitation and mismatched Auth identity", async () => {
    const h = harness();
    await ready(h);
    await assert.rejects(() =>
      acceptStaffInvitation("expired-token-1234567890", "invite", "req", h.repo, h.auth)
    );
    const badAuth = {
      ...h.auth,
      verify: async () => ({
        id: "other-auth-id",
        operationId: [...h.operations.keys()][0]!,
        invited: true,
      }),
    };
    await assert.rejects(() =>
      acceptStaffInvitation("valid-token-1234567890123", "invite", "req", h.repo, badAuth)
    );
    assert.equal([...h.operations.values()][0]!.status, "INVITED");
  });
  it("sets password before atomic activation and keeps grants out of safe output", async () => {
    const h = harness();
    await ready(h);
    const grant = await acceptStaffInvitation(
      "valid-token-1234567890123",
      "invite",
      "req",
      h.repo,
      h.auth
    );
    const op = [...h.operations.values()][0]!;
    assert.equal(op.status, "ACCEPTED");
    assert.equal(op.grant_hash, grantHash(grant));
    await completeStaffOnboarding(grant, "LongNewPassword123!", "req", h.repo, h.auth);
    assert.equal(op.status, "ACTIVE");
    assert.equal(h.calls.passwords, 1);
    assert.equal(h.events.at(-1), "complete");
    const safe = JSON.stringify(safeOperation(op));
    assert.equal(safe.includes(grant), false);
    assert.equal(safe.includes(op.grant_hash!), false);
  });
  it("invalid/expired grant or weak password cannot activate", async () => {
    const h = harness();
    await ready(h);
    const grant = await acceptStaffInvitation(
      "valid-token-1234567890123",
      "invite",
      "req",
      h.repo,
      h.auth
    );
    await assert.rejects(() => completeStaffOnboarding(grant, "short", "req", h.repo, h.auth));
    await assert.rejects(() =>
      completeStaffOnboarding("invalid", "LongNewPassword123!", "req", h.repo, h.auth)
    );
    [...h.operations.values()][0]!.grant_expires_at = new Date(0).toISOString();
    await assert.rejects(() =>
      completeStaffOnboarding(grant, "LongNewPassword123!", "req", h.repo, h.auth)
    );
    assert.equal(h.calls.passwords, 0);
  });
  it("password failure keeps account pending, allowing retry", async () => {
    const h = harness();
    await ready(h);
    const grant = await acceptStaffInvitation(
      "valid-token-1234567890123",
      "invite",
      "req",
      h.repo,
      h.auth
    );
    h.failPassword();
    await assert.rejects(() =>
      completeStaffOnboarding(grant, "LongNewPassword123!", "req", h.repo, h.auth)
    );
    assert.equal([...h.operations.values()][0]!.status, "ACCEPTED");
  });
  it("activation DB failure leaves pending and recovers after lease expiry", async () => {
    const h = harness();
    await ready(h);
    const grant = await acceptStaffInvitation(
      "valid-token-1234567890123",
      "invite",
      "req",
      h.repo,
      h.auth
    );
    h.setFail("complete");
    await assert.rejects(() =>
      completeStaffOnboarding(grant, "LongNewPassword123!", "req", h.repo, h.auth)
    );
    const op = [...h.operations.values()][0]!;
    assert.equal(op.status, "ACCEPTED");
    op.lease_id = null; // emulate DB lease expiry, no real DB
    await completeStaffOnboarding(grant, "LongNewPassword123!", "req", h.repo, h.auth);
    assert.equal(op.status, "ACTIVE");
  });
  it("explicit resend resumes unfinished onboarding and invalidates its old grant", async () => {
    const h = harness();
    await ready(h);
    await acceptStaffInvitation("valid-token-1234567890123", "invite", "req", h.repo, h.auth);
    await runProvisioning(
      clone([...h.operations.values()][0]!),
      actor,
      "req",
      h.repo,
      h.auth,
      true
    );
    assert.equal(h.calls.sends, 2);
    assert.equal([...h.operations.values()][0]!.grant_hash, null);
  });
});

describe("STAFF invitation HTTP and migration safety", () => {
  it("requires ACTIVE ADMIN and returns sanitized 202 envelope", async () => {
    const h = harness();
    const response = await adminInvitationRequest(
      req("admin/staff", payload),
      "create",
      undefined,
      { sessionDeps: session(), repository: h.repo, auth: h.auth, enabled: () => {} }
    );
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const text = await response.text();
    assert.equal(text.includes("auth_user_id"), false);
    assert.equal(text.includes("lease"), false);
    const denied = await adminInvitationRequest(req("admin/staff", payload), "create", undefined, {
      sessionDeps: session({ ...base, role: "STAFF" }),
      repository: h.repo,
      auth: h.auth,
      enabled: () => {},
    });
    assert.equal(denied.status, 403);
  });
  it("origin enforcement rejects cross-site onboarding before any Auth request", async () => {
    const previous = process.env.STAFF_INVITATION_ORIGIN;
    process.env.STAFF_INVITATION_ORIGIN = "http://localhost:3000";
    try {
      const h = harness();
      const request = req("staff-onboarding/accept", {
        token_hash: "valid-token-1234567890123",
        type: "invite",
      });
      request.headers.set("Origin", "https://evil.example");
      const response = await staffOnboardingRequest(request, "accept", {
        repository: h.repo,
        auth: h.auth,
        enabled: () => {},
      });
      assert.equal(response.status, 403);
    } finally {
      if (previous === undefined) delete process.env.STAFF_INVITATION_ORIGIN;
      else process.env.STAFF_INVITATION_ORIGIN = previous;
    }
  });
  it("enforces exact trusted origins and redacts migration/provider failures", () => {
    const old = process.env.STAFF_INVITATION_ORIGIN;
    try {
      for (const value of [
        "https://site.example/evil",
        "https://evil@example.com",
        "https://site.example/",
        "javascript:evil",
      ]) {
        process.env.STAFF_INVITATION_ORIGIN = value;
        assert.throws(invitationOrigin);
      }
    } finally {
      if (old === undefined) delete process.env.STAFF_INVITATION_ORIGIN;
      else process.env.STAFF_INVITATION_ORIGIN = old;
    }
    assert.throws(
      () => mapProvisioningDatabaseError({ code: "PGRST202", message: "SECRET SCHEMA DETAIL" }),
      (e: unknown) => e instanceof AuthError && e.status === 503 && !e.message.includes("SECRET")
    );
  });
  it("draft SQL restricts client access and makes profile activation and audit atomic", () => {
    const sql = fs.readFileSync(
      "supabase/migrations/20261126000018_staff_invitation_provisioning.sql",
      "utf8"
    );
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(
      sql,
      /REVOKE ALL ON public.staff_provisioning_operations FROM PUBLIC,anon,authenticated,service_role/
    );
    assert.match(sql, /UNIQUE \(actor_user_id,idempotency_key\)/);
    assert.match(sql, /pg_advisory_xact_lock/);
    assert.match(sql, /FOR UPDATE/);
    assert.match(sql, /role='STAFF'/);
    assert.match(sql, /UPDATE public.users SET account_status='ACTIVE'/);
    assert.match(sql, /INSERT INTO public.audit_logs/);
    assert.match(sql, /REVOKE ALL ON FUNCTION.*FROM PUBLIC,anon,authenticated/);
    assert.equal(/ALTER TABLE public.users/.test(sql), false);
  });
});

// Adapter tests use SDK-shaped stubs. No provider or database network calls.
describe("Supabase invitation adapter ownership", () => {
  it("uses predetermined identity and refuses an existing Auth identity owned by another operation", async () => {
    const h = harness();
    await ready(h);
    const op = [...h.operations.values()][0]!;
    const client = {
      auth: {
        admin: {
          getUserById: async () => ({
            data: {
              user: {
                id: op.auth_user_id,
                email: op.email,
                app_metadata: { pinjam_staff_operation: "other-operation" },
              },
            },
            error: null,
          }),
        },
      },
    } as unknown as NonNullable<Parameters<typeof createInvitationAuthGateway>[0]>["admin"];
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://testing.invalid";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-test-key";
    await assert.rejects(
      () => createInvitationAuthGateway({ admin: client }).ensure(op),
      (e: unknown) => e instanceof AuthError && e.code === "EMAIL_ALREADY_EXISTS"
    );
  });
  it("recovers create timeout by exact Auth UUID without taking over by email", async () => {
    const h = harness();
    await ready(h);
    const op = [...h.operations.values()][0]!;
    let made = false;
    let creates = 0;
    const user = {
      id: op.auth_user_id,
      email: op.email,
      app_metadata: { pinjam_staff_operation: op.id },
    };
    const client = {
      auth: {
        admin: {
          getUserById: async (id: string) => {
            assert.equal(id, op.auth_user_id);
            return { data: { user: made ? user : null }, error: made ? null : { status: 404 } };
          },
          createUser: async (args: { id: string; email: string; email_confirm: boolean }) => {
            assert.equal(args.id, op.auth_user_id);
            assert.equal(args.email_confirm, false);
            creates++;
            made = true;
            return { data: { user: null }, error: { status: 504, code: "timeout" } };
          },
        },
      },
    } as unknown as NonNullable<Parameters<typeof createInvitationAuthGateway>[0]>["admin"];
    await createInvitationAuthGateway({ admin: client }).ensure(op);
    assert.equal(creates, 1);
  });
});

describe("Onboarding HTTP credential boundaries", () => {
  it("issues only an HttpOnly short-lived grant and clears it after completion", async () => {
    const h = harness();
    await ready(h);
    const deps = { repository: h.repo, auth: h.auth, enabled: () => {} };
    const response = await staffOnboardingRequest(
      req("staff-onboarding/accept", { token_hash: "valid-token-1234567890123", type: "invite" }),
      "accept",
      deps
    );
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { ready: true });
    const cookie = response.headers.get("set-cookie")!;
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=strict/i);
    assert.match(cookie, /Max-Age=900/i);
    assert.match(cookie, /Path=\/api\/v1\/staff-onboarding/);
    const completeReq = req("staff-onboarding/complete", { password: "LongNewPassword123!" });
    completeReq.cookies.set("pinjam_staff_onboarding", cookie.split(";")[0]!.split("=")[1]!);
    const completed = await staffOnboardingRequest(completeReq, "complete", deps);
    assert.equal(completed.status, 200);
    assert.equal((await completed.json()).data.login_required, true);
    assert.match(completed.headers.get("set-cookie")!, /Max-Age=0/);
  });
  it("rejects no-grant activation and extra onboarding fields", async () => {
    const h = harness();
    await ready(h);
    const deps = { repository: h.repo, auth: h.auth, enabled: () => {} };
    const noGrant = await staffOnboardingRequest(
      req("staff-onboarding/complete", { password: "LongNewPassword123!" }),
      "complete",
      deps
    );
    assert.equal(noGrant.status, 401);
    const injected = await staffOnboardingRequest(
      req("staff-onboarding/accept", {
        token_hash: "valid-token-1234567890123",
        type: "invite",
        role: "ADMIN",
      }),
      "accept",
      deps
    );
    assert.equal(injected.status, 400);
    assert.equal(h.calls.passwords, 0);
  });
});

describe("Pending STAFF operational boundary", () => {
  it("rejects a verified Auth identity while its STAFF profile is still pending", async () => {
    const pending = {
      ...base,
      role: "STAFF" as const,
      account_status: "PENDING_VERIFICATION" as const,
    };
    await assert.rejects(
      () => requireStaffOrAdmin(req("staff/dashboard"), session(pending)),
      (error: unknown) =>
        error instanceof AuthError && error.status === 403 && error.code === "ACCOUNT_NOT_ACTIVE"
    );
  });
});

describe("Final migration 018 remediation", () => {
  it("returns an ACTIVE claim result without any Auth/email or follow-up transition", async () => {
    for (const resend of [false, true]) {
      const h = harness();
      // RESERVED forces the worker path for both retry variants; the locked
      // database result then reports concurrent onboarding completion.
      const pending = await h.repo.transition("reserve", {
        actor,
        key: "race-test-key",
        data: { ...payload, request_hash: "hash" },
        requestId: "req_race",
      });
      const transitions: string[] = [];
      const repo: ProvisioningRepository = {
        ...h.repo,
        async transition(action) {
          transitions.push(action);
          assert.equal(action, "claim");
          return { ...pending, status: "ACTIVE", lease_id: null, lease_until: null };
        },
      };
      const result = await runProvisioning(pending, actor, "req_race", repo, h.auth, resend);
      assert.equal(result.status, "ACTIVE");
      assert.deepEqual(transitions, ["claim"]);
      assert.deepEqual(h.calls, { ensure: 0, creates: 0, sends: 0, passwords: 0 });
      assert.equal("auth_user_id" in result, false);
    }
  });
  it("keeps the production SQL guards fail-closed and resets only the new table ACL", () => {
    const sql = fs.readFileSync(
      "supabase/migrations/20261126000018_staff_invitation_provisioning.sql",
      "utf8"
    );
    const guard =
      /IF p_lease IS NULL\s+OR v\.lease_id IS NULL\s+OR v\.lease_until IS NULL\s+OR v\.lease_id IS DISTINCT FROM p_lease\s+OR v\.lease_until <= clock_timestamp\(\)/g;
    assert.equal([...sql.matchAll(guard)].length, 2);
    assert.doesNotMatch(sql, /v_now TIMESTAMPTZ :=/);
    const locksDone = sql.indexOf("v_now := clock_timestamp();");
    assert.ok(locksDone > sql.indexOf("THEN RAISE EXCEPTION 'PINJAM_STAFF:PROFILE_CONFLICT'"));
    assert.equal(
      (sql.match(/lease_until=clock_timestamp\(\)\+interval '3 minutes'/g) ?? []).length,
      2
    );
    const revoke = sql.indexOf(
      "REVOKE ALL ON public.staff_provisioning_operations FROM PUBLIC,anon,authenticated,service_role;"
    );
    const grant = sql.indexOf(
      "GRANT SELECT,INSERT,UPDATE ON public.staff_provisioning_operations TO service_role;"
    );
    assert.ok(revoke > 0 && grant > revoke);
    assert.doesNotMatch(sql, /ALTER DEFAULT PRIVILEGES/);
    // These are source-shape checks, not proof of PostgreSQL runtime semantics.
  });
});
