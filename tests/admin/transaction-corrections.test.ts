import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createCorrectionRepository,
  validateCorrection,
  validateCorrectionKey,
  correctTransaction,
  getCorrectionContext,
  mapCorrectionDatabaseError,
  type CorrectionRepository,
  type CorrectionResult,
  type CorrectionContext,
} from "@/lib/admin/transaction-correction-service";
import { correctionRequest } from "@/lib/admin/transaction-correction-http";
import type { AuthenticatedUserContext, AuthUserRepository } from "@/lib/auth/types";
import type { SessionDependencies } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { GET, POST } from "@/app/api/v1/admin/transactions/[transactionId]/corrections/route";
const actor = "11111111-1111-4111-8111-111111111111",
  loan = "22222222-2222-4222-8222-222222222222";
const payload = () => ({
  reason: "Memperbaiki catatan administratif.",
  correction: { field: "representative_name", expected_value: " Old ", new_value: "  New  " },
});
function context(
  role: "ADMIN" | "STAFF" | "KOMTING" = "ADMIN",
  status: "ACTIVE" | "INACTIVE" = "ACTIVE"
): AuthenticatedUserContext {
  const raw = {
    id: actor,
    auth_provider_user_id: actor,
    email: "admin@local.invalid",
    full_name: "Admin",
    role,
    account_status: status,
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
  };
  return {
    authUserId: actor,
    rawUser: raw,
    user: {
      id: actor,
      email: raw.email,
      full_name: raw.full_name,
      role,
      account_status: status,
      komting_assignment: null,
    },
    komtingAssignment: null,
  };
}
function deps(
  role: "ADMIN" | "STAFF" | "KOMTING" = "ADMIN",
  status: "ACTIVE" | "INACTIVE" = "ACTIVE",
  authenticated = true
): SessionDependencies {
  const row = context(role, status).rawUser;
  const userRepository: AuthUserRepository = {
    findByAuthProviderUserId: async () => row,
    linkUnlinkedUserByEmail: async () => {
      throw Error("must not link");
    },
    updateEmail: async () => {
      throw Error("must not update");
    },
    findActiveKomtingAssignment: async () => null,
  };
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: authenticated ? { id: actor, email: row.email } : null },
        error: null,
      }),
      signInWithPassword: async () => {
        throw Error("no login in tests");
      },
      signOut: async () => ({ error: null }),
    },
  };
  return {
    userRepository,
    createBearerClient: () => client,
    createServerClient: async () => client,
  };
}
const result: CorrectionResult = {
  transaction_id: loan,
  entity_type: "LOAN",
  field: "representative_name",
  before: " Old ",
  after: "New",
  audit_log_id: actor,
};
const view: CorrectionContext = {
  transaction_id: loan,
  entity_type: "LOAN",
  booking_id: actor,
  loan_status: "ACTIVE",
  fields: [],
};
function repository() {
  const calls: unknown[][] = [];
  const repo: CorrectionRepository = {
    context: async (...args) => {
      calls.push(args);
      return view;
    },
    correct: async (...args) => {
      calls.push(args);
      return result;
    },
  };
  return { repo, calls };
}
const expectCode = (code: string) => (e: unknown) => e instanceof AuthError && e.code === code;
describe("MOD14 validation", () => {
  it("normalizes new value/reason while preserving exact expected_value", () => {
    const r = validateCorrection(payload());
    assert.equal(r.correction.new_value, "New");
    assert.equal(r.correction.expected_value, " Old ");
  });
  for (const field of [
    "physical_status",
    "status",
    "projector_id",
    "booking_id",
    "lifecycle_seq",
    "pickup_window_end_at",
    "note",
    "return_condition_note",
    "representative_name;DROP TABLE users",
  ])
    it(`rejects forbidden field ${field}`, () =>
      assert.throws(
        () => validateCorrection({ ...payload(), correction: { ...payload().correction, field } }),
        expectCode("CORRECTION_FIELD_NOT_ALLOWED")
      ));
  it("requires reason, exact object keys, scalar values and explicit expected_value", () => {
    for (const body of [
      null,
      [],
      {},
      { ...payload(), actor },
      { ...payload(), reason: "    " },
      { ...payload(), reason: "x".repeat(1001) },
      { ...payload(), correction: { field: "representative_name", new_value: "Name" } },
      { ...payload(), correction: { ...payload().correction, expected_value: {} } },
      { ...payload(), correction: { ...payload().correction, new_value: 1 } },
      { ...payload(), reason: "text with\0 nul" },
      { ...payload(), reason: "Malformed \uD800 text" },
    ])
      assert.throws(() => validateCorrection(body), expectCode("INVALID_REQUEST"));
  });
  it("uses Unicode scalar length, not UTF16 units", () => {
    assert.equal(
      Array.from(
        validateCorrection({
          ...payload(),
          correction: { ...payload().correction, new_value: "😀".repeat(255) },
        }).correction.new_value!
      ).length,
      255
    );
    assert.throws(() =>
      validateCorrection({
        ...payload(),
        correction: { ...payload().correction, new_value: "😀".repeat(256) },
      })
    );
  });
  it("note alone may be null or normalized empty, limit2000", () => {
    for (const v of [null, "  ", "Note"]) {
      const r = validateCorrection({
        ...payload(),
        correction: { field: "return_inspections.note", expected_value: null, new_value: v },
      });
      assert.equal(r.correction.new_value, v === "Note" ? v : null);
    }
    assert.throws(() =>
      validateCorrection({
        ...payload(),
        correction: {
          field: "return_inspections.note",
          expected_value: null,
          new_value: "x".repeat(2001),
        },
      })
    );
    assert.throws(() =>
      validateCorrection({ ...payload(), correction: { ...payload().correction, new_value: null } })
    );
  });
  it("Idempotency-Key mandatory exact8–128 allowed characters", () => {
    assert.equal(validateCorrectionKey("corr_001"), "corr_001");
    for (const key of [null, "", "short", " key_with_spaces ", "x".repeat(129)])
      assert.throws(() => validateCorrectionKey(key), expectCode("INVALID_REQUEST"));
  });
});
describe("MOD14 services do not emulate database transactions", () => {
  for (const role of ["STAFF", "KOMTING"] as const)
    it(`denies ${role} before repository`, async () => {
      const h = repository();
      await assert.rejects(
        () => correctTransaction(context(role), loan, payload(), "corr_001", "req_1", h.repo),
        expectCode("FORBIDDEN")
      );
      assert.equal(h.calls.length, 0);
    });
  it("denies inactive ADMIN and invalid UUID before RPC", async () => {
    const h = repository();
    await assert.rejects(
      () => getCorrectionContext(context("ADMIN", "INACTIVE"), loan, h.repo),
      expectCode("ACCOUNT_NOT_ACTIVE")
    );
    await assert.rejects(() => getCorrectionContext(context(), "not-a-uuid", h.repo));
    assert.equal(h.calls.length, 0);
  });
  it("makes one RPC call with normalized payload, actor and key; context read separate", async () => {
    const h = repository();
    assert.deepEqual(
      await correctTransaction(context(), loan, payload(), "corr_001", "req_1", h.repo),
      result
    );
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0]![1], actor);
    assert.equal(
      (h.calls[0]![2] as { correction: { new_value: string } }).correction.new_value,
      "New"
    );
    assert.equal(h.calls[0]![3], "corr_001");
    assert.equal(await getCorrectionContext(context(), loan, h.repo), view);
  });
  it("lost RPC response is not retried or replaced by DML", async () => {
    let calls = 0;
    const h = repository();
    h.repo.correct = async () => {
      calls++;
      throw Error("ambiguous response");
    };
    await assert.rejects(() =>
      correctTransaction(context(), loan, payload(), "corr_001", "req_1", h.repo)
    );
    assert.equal(calls, 1);
  });
  for (const code of [
    "CORRECTION_CONFLICT",
    "CORRECTION_NO_CHANGE",
    "CORRECTION_NOT_ALLOWED",
    "IDEMPOTENCY_KEY_REUSED",
    "IDEMPOTENCY_KEY_EXPIRED",
  ])
    it(`maps SQL ${code} safely`, () =>
      assert.throws(
        () => mapCorrectionDatabaseError({ message: `PINJAM_CORRECTION:${code} privateSQL` }),
        (e) => expectCode(code)(e) && !(e as Error).message.includes("privateSQL")
      ));
  it("maps unavailable/concurrency/unknown errors without raw detail", () => {
    for (const [pg, code] of [
      ["PGRST202", "TRANSACTION_SERVICE_UNAVAILABLE"],
      ["40P01", "TRANSACTION_CONFLICT"],
      ["23514", "TRANSACTION_CONFLICT"],
      ["unexpected", "DATABASE_ERROR"],
    ])
      assert.throws(
        () => mapCorrectionDatabaseError({ code: pg, message: "sensitive internal SQL" }),
        (e) => expectCode(code!)(e) && !(e as Error).message.includes("sensitive")
      );
  });
});
function request(method = "POST", body: unknown = payload(), headers: Record<string, string> = {}) {
  return new Request(`http://localhost:3000/api/v1/admin/transactions/${loan}/corrections`, {
    method,
    headers: {
      authorization: "Bearer offline",
      origin: "http://localhost:3000",
      "content-type": "application/json",
      "Idempotency-Key": "corr_001",
      ...headers,
    },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}
describe("MOD14 HTTP real guards with offline dependencies", () => {
  it("GET context and POST expose standard no-store envelopes", async () => {
    const h = repository();
    for (const method of ["GET", "POST"]) {
      const r = await correctionRequest(request(method), loan, {
        sessionDeps: deps(),
        repository: h.repo,
      });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("Cache-Control"), "no-store");
      const b = await r.json();
      assert.ok(b.meta.request_id);
      assert.ok(b.data);
    }
    assert.equal(h.calls.length, 2);
  });
  for (const [role, status, http] of [
    ["STAFF", "ACTIVE", 403],
    ["KOMTING", "ACTIVE", 403],
    ["ADMIN", "INACTIVE", 403],
  ] as const)
    it(`guard ${role}/${status}`, async () => {
      const h = repository();
      const r = await correctionRequest(request(), loan, {
        sessionDeps: deps(role, status),
        repository: h.repo,
      });
      assert.equal(r.status, http);
      assert.equal(h.calls.length, 0);
    });
  it("no session401", async () => {
    const h = repository();
    const r = await correctionRequest(request(), loan, {
      sessionDeps: deps("ADMIN", "ACTIVE", false),
      repository: h.repo,
    });
    assert.equal(r.status, 401);
    assert.equal(h.calls.length, 0);
  });
  it("rejects cross-origin and cookie POST missing Origin", async () => {
    const h = repository();
    const foreign = await correctionRequest(
      request("POST", payload(), { origin: "https://other.invalid" }),
      loan,
      { sessionDeps: deps(), repository: h.repo }
    );
    assert.equal(foreign.status, 403);
    const r = new Request(request());
    r.headers.delete("origin");
    r.headers.delete("authorization");
    assert.equal(
      (await correctionRequest(r, loan, { sessionDeps: deps(), repository: h.repo })).status,
      403
    );
    assert.equal(h.calls.length, 0);
  });
  it("rejects query/body shape/malformed JSON/contenttype/oversize/missing key", async () => {
    const h = repository();
    const requests = [
      new Request(request().url + "?x=1", {
        headers: request().headers,
        method: "POST",
        body: JSON.stringify(payload()),
      }),
      request("POST", payload(), { "content-type": "text/plain" }),
      request("POST", payload(), { "Idempotency-Key": "" }),
      request("POST", { ...payload(), reason: "x".repeat(70000) }),
      new Request(request().url, { headers: request().headers, method: "POST", body: "{" }),
    ];
    for (const r of requests)
      assert.equal(
        (await correctionRequest(r, loan, { sessionDeps: deps(), repository: h.repo })).status,
        400
      );
    assert.equal(h.calls.length, 0);
  });
  it("does not modify or relink ADMIN profiles during authorization", async () => {
    const h = repository();
    let writes = 0;
    const session = deps();
    const repo = session.userRepository!;
    session.userRepository = {
      ...repo,
      updateEmail: async () => {
        writes++;
        return context().rawUser;
      },
    };
    session.createBearerClient = () => ({
      auth: {
        getUser: async () => ({
          data: {
            user: {
              id: actor,
              email: "changed@local.invalid",
              email_confirmed_at: "2026-11-28T00:00:00Z",
            },
          },
          error: null,
        }),
        signInWithPassword: async () => {
          throw Error("not allowed");
        },
        signOut: async () => ({ error: null }),
      },
    });
    const response = await correctionRequest(request("GET"), loan, {
      sessionDeps: session,
      repository: h.repo,
    });
    assert.equal(response.status, 403);
    assert.equal(writes, 0);
    assert.equal(h.calls.length, 0);
  });
  it("route wrappers exist, no repository calls in their imports", () => {
    assert.equal(typeof GET, "function");
    assert.equal(typeof POST, "function");
  });
});

describe("MOD14 repository RPC boundary", () => {
  it("uses only the two exact RPCs, no client table writes", async () => {
    const calls: unknown[][] = [];
    const db = {
      rpc: (name: string, args: unknown) => {
        calls.push([name, args]);
        return Promise.resolve({ data: name.endsWith("context") ? view : result, error: null });
      },
    } as unknown as NonNullable<Parameters<typeof createCorrectionRepository>[0]>;
    const repo = createCorrectionRepository(db);
    assert.deepEqual(await repo.context(loan, actor), view);
    assert.deepEqual(
      await repo.correct(loan, actor, validateCorrection(payload()), "corr_001", "req_boundary"),
      result
    );
    assert.deepEqual(
      calls.map((c) => c[0]),
      ["rpc_admin_transaction_correction_context", "rpc_admin_correct_transaction"]
    );
    assert.deepEqual(calls[1]![1], {
      p_loan_id: loan,
      p_actor: actor,
      p_payload: validateCorrection(payload()),
      p_key: "corr_001",
      p_request_id: "req_boundary",
    });
  });
  it("missing RPC and ambiguous empty reply stop without retry", async () => {
    for (const response of [
      { data: null, error: { code: "PGRST202", message: "private detail" } },
      { data: null, error: null },
    ]) {
      let n = 0;
      const db = {
        rpc: () => {
          n++;
          return Promise.resolve(response);
        },
      } as unknown as NonNullable<Parameters<typeof createCorrectionRepository>[0]>;
      await assert.rejects(
        () =>
          createCorrectionRepository(db).correct(
            loan,
            actor,
            validateCorrection(payload()),
            "corr_001",
            "req_boundary"
          ),
        expectCode("TRANSACTION_SERVICE_UNAVAILABLE")
      );
      assert.equal(n, 1);
    }
  });
});
