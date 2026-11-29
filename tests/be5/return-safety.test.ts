import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import type { SessionDependencies } from "@/lib/auth/session";
import { handleStaffReturn } from "@/lib/loans/return-http";
import {
  confirmStaffReturn,
  type ReturnRepository,
  type ReturnConfirmationResult,
} from "@/lib/loans/return-service";
import {
  createSupabaseReturnExecutionStore,
  ReturnRollbackError,
} from "@/lib/loans/return-idempotency";
import {
  createSupabaseEvidenceStorage,
  EvidenceUploadRejectedError,
  type EvidenceStorageAdapter,
} from "@/lib/storage/evidence-storage";
import { memoryReturnStore } from "./helpers/return-store";

// All adapters in this suite are mocks. Even the HTTP-adapter tests replace fetch.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://placeholder-test.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service-role-key";

function harness() {
  const loanId = randomUUID();
  const id = randomUUID();
  const user = {
    id,
    auth_provider_user_id: id,
    full_name: "Petugas",
    email: "staff@example.test",
    role: "STAFF" as const,
    account_status: "ACTIVE" as const,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
  };
  const context: AuthenticatedUserContext = {
    authUserId: id,
    user,
    rawUser: user,
    komtingAssignment: null,
  };
  const objects = new Set<string>();
  const calls = { upload: 0, rpc: 0, cleanup: 0 };
  let failUpload: Error | null = null,
    failCleanup = false;
  let rpcError: Error | null = null;
  let waitRpc: Promise<void> | null = null;
  const storage: EvidenceStorageAdapter = {
    async uploadEvidencePhoto({ storageKey }) {
      calls.upload++;
      assert.ok(storageKey);
      assert.equal(objects.has(storageKey), false);
      objects.add(storageKey); // models upload COMMIT followed by a lost response
      if (failUpload) throw failUpload;
      return { storageKey };
    },
    async deleteEvidencePhoto(key) {
      calls.cleanup++;
      if (failCleanup) throw Error("cleanup outcome unknown");
      objects.delete(key);
    },
    async createSignedEvidenceUrl() {
      return null;
    },
  };
  const repository: ReturnRepository = {
    async confirmReturnAtomic(params) {
      calls.rpc++;
      if (waitRpc) await waitRpc;
      if (rpcError) throw rpcError;
      return {
        loan: { id: loanId, status: "RETURNED", returned_at: "2026-11-29T03:00:00Z" },
        inspection: {
          id: randomUUID(),
          projector_condition: "DAMAGED",
          accessories_condition: "COMPLETE",
          unit_disposition: "MAINTENANCE",
          evidence_photo_storage_key: params.evidencePhotoStorageKey ?? null,
          inspected_at: "2026-11-29T03:00:00Z",
        },
        projector: { id: randomUUID(), physical_status: "MAINTENANCE" },
        fine: {
          id: randomUUID(),
          fine_type: "NONE",
          amount: 0,
          overdue_minutes: 0,
          status: "EXEMPT",
        },
      } satisfies ReturnConfirmationResult;
    },
    async findLoanById() {
      return null;
    },
    async getLoanReturnSummary() {
      return null;
    },
    async getKomtingLoanDetail() {
      return null;
    },
    async findQrTokenForLoan() {
      return null;
    },
  };
  const store = memoryReturnStore();
  const deps = { repository, storage, idempotencyStore: store };
  const file = (lastByte = 0, name = "photo.jpg") =>
    new File([new Uint8Array([255, 216, 255, lastByte])], name, { type: "image/jpeg" });
  const body = () => ({
    confirmed: true,
    returned_by: "KOMTING",
    qr_payload: "test-qr",
    projector_condition: "DAMAGED",
    accessories_condition: "COMPLETE",
    evidence_photo: file(),
  });
  const call = (payload: unknown = body(), key = "return_key_001", actor = context) =>
    confirmStaffReturn(actor, loanId, payload, key, randomUUID(), deps);
  return {
    loanId,
    user,
    context,
    objects,
    calls,
    deps,
    store,
    file,
    body,
    call,
    failUpload: (
      error: Error = new EvidenceUploadRejectedError({
        status: 503,
        code: "STORAGE_UPLOAD_FAILED",
        message: "Upload rejected",
      })
    ) => {
      failUpload = error;
    },
    resumeUpload: () => {
      failUpload = null;
    },
    clearRpcError: () => {
      rpcError = null;
    },
    failCleanup: () => {
      failCleanup = true;
    },
    setRpcError: (error: Error) => {
      rpcError = error;
    },
    pauseRpc: () => {
      let resume!: () => void;
      waitRpc = new Promise<void>((r) => {
        resume = r;
      });
      return resume;
    },
  };
}
function code(expected: string) {
  return (error: unknown) => {
    assert.ok(error instanceof AuthError);
    assert.equal(error.code, expected);
    return true;
  };
}
function session(h: ReturnType<typeof harness>): SessionDependencies {
  return {
    createBearerClient: () => ({
      auth: {
        getUser: async () => ({
          data: { user: { id: h.user.id, email: h.user.email } },
          error: null,
        }),
        signInWithPassword: async () => {
          throw Error("No login");
        },
        signOut: async () => {
          throw Error("No logout");
        },
      },
    }),
    userRepository: {
      findByAuthProviderUserId: async () => h.user,
      linkUnlinkedUserByEmail: async () => null,
      updateEmail: async () => null,
      findActiveKomtingAssignment: async () => null,
    },
  };
}

describe("Return confirmation and durable idempotency (offline)", () => {
  it("requires literal boolean true before any claim, upload or RPC", async () => {
    for (const confirmed of [undefined, false, "true", "false", 1, null, [], {}]) {
      const h = harness();
      h.deps.idempotencyStore.claim = async () => {
        throw Error("claim must not run");
      };
      await assert.rejects(h.call({ ...h.body(), confirmed }), code("INVALID_REQUEST"));
      assert.deepEqual(h.calls, { rpc: 0, upload: 0, cleanup: 0 });
    }
  });
  it("requires a valid key before uploading", async () => {
    const h = harness();
    for (const key of ["", "short", " whitespace ", "x".repeat(129)]) {
      await assert.rejects(h.call(h.body(), key), code("INVALID_REQUEST"));
    }
    assert.equal(h.calls.upload, 0);
  });
  it("validates disposition, fine and actual image bytes before all mutations", async () => {
    const h = harness();
    for (const extra of [
      { unit_disposition: "AVAILABLE" },
      { fine_amount: NaN },
      { evidence_photo: new File(["not an image"], "photo.jpg", { type: "image/jpeg" }) },
    ]) {
      await assert.rejects(h.call({ ...h.body(), ...extra }), code("INVALID_REQUEST"));
    }
    assert.equal(h.calls.upload, 0);
  });
  it("replays identical content across distinct multipart File objects without extra effects", async () => {
    const h = harness();
    const first = await h.call();
    const second = await h.call({ ...h.body(), evidence_photo: h.file(0, "renamed.jpg") });
    assert.deepEqual(second, first);
    assert.equal(h.calls.rpc, 1);
    assert.equal(h.calls.upload, 1);
    assert.equal(h.objects.size, 1);
  });
  it("compares actual photo contents, not filename or size, and rejects changed fields", async () => {
    const h = harness();
    await h.call();
    for (const extra of [
      { evidence_photo: h.file(1) },
      { note: "different" },
      { qr_payload: "other-qr" },
    ]) {
      await assert.rejects(h.call({ ...h.body(), ...extra }), code("IDEMPOTENCY_KEY_REUSED"));
    }
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.rpc, 1);
  });
  it("concurrent identical requests have only one uploader and executor", async () => {
    const h = harness();
    const results = await Promise.allSettled([h.call(), h.call()]);
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    const denied = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
    assert.equal(denied.reason.code, "RETURN_OUTCOME_UNCERTAIN");
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.rpc, 1);
    assert.equal(h.objects.size, 1);
    await h.call();
    assert.equal(h.calls.rpc, 1);
  });
  it("different keys and actors for the same loan cannot upload concurrently", async () => {
    const h = harness();
    const other = { ...h.context, user: { ...h.user, id: randomUUID() } };
    const results = await Promise.allSettled([h.call(), h.call(h.body(), "another_key", other)]);
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    const denied = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
    assert.equal(denied.reason.code, "RETURN_ALREADY_CLAIMED");
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.rpc, 1);
  });
  it("changed payload with the same key conflicts even while the owner is executing", async () => {
    const h = harness();
    const resume = h.pauseRpc();
    const first = h.call();
    while (h.calls.rpc === 0) await new Promise((r) => setImmediate(r));
    await assert.rejects(h.call({ ...h.body(), note: "changed" }), code("IDEMPOTENCY_KEY_REUSED"));
    resume();
    await first;
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.rpc, 1);
  });
  it("explicit upload rejection is cleaned BEFORE releasing; replay never uploads again", async () => {
    const h = harness();
    h.failUpload();
    await assert.rejects(h.call(), code("STORAGE_UPLOAD_FAILED"));
    assert.equal(h.objects.size, 0);
    assert.equal(h.calls.rpc, 0);
    await assert.rejects(h.call(), code("STORAGE_UPLOAD_FAILED"));
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.cleanup, 1);
  });
  it("a definitively failed attempt can be replaced only deliberately after cleanup", async () => {
    const h = harness();
    h.failUpload();
    await assert.rejects(h.call(), code("STORAGE_UPLOAD_FAILED"));
    h.resumeUpload();
    const result = await h.call(h.body(), "new_return_key");
    assert.equal(result.status, 200);
    assert.equal(h.objects.size, 1);
    assert.equal(h.calls.rpc, 1);
    await assert.rejects(h.call(), code("STORAGE_UPLOAD_FAILED"));
  });
  it("lost upload response keeps its reservation because a late Storage commit remains possible", async () => {
    const h = harness();
    h.failUpload(Error("upload timeout"));
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    await assert.rejects(h.call(h.body(), "another_key"), code("RETURN_ALREADY_CLAIMED"));
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.rpc, 0);
    assert.equal(h.calls.cleanup, 0);
  });
  it("unknown cleanup outcome keeps the fence and does not retry or call RPC", async () => {
    const h = harness();
    h.failUpload();
    h.failCleanup();
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    await assert.rejects(h.call(h.body(), "another_key"), code("RETURN_ALREADY_CLAIMED"));
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.rpc, 0);
    assert.equal(h.objects.size, 1);
  });
  it("ambiguous RPC retains evidence and reservations; no repeated inspection/audit call", async () => {
    const h = harness();
    h.setRpcError(Error("response lost after possible commit"));
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    assert.equal(h.calls.rpc, 1);
    assert.equal(h.objects.size, 1);
    assert.equal(h.calls.cleanup, 0);
  });
  it("proven SQL rejection cleans evidence, preserves the error, and caches it", async () => {
    const h = harness();
    h.setRpcError(
      new ReturnRollbackError({ status: 422, code: "QR_INVALID", message: "QR tidak cocok" })
    );
    await assert.rejects(h.call(), code("QR_INVALID"));
    await assert.rejects(h.call(), code("QR_INVALID"));
    assert.equal(h.calls.rpc, 1);
    assert.equal(h.objects.size, 0);
    assert.equal(h.calls.cleanup, 1);
  });
  it("failure saving the response AFTER RPC must not cause RPC replay or evidence deletion", async () => {
    const h = harness();
    h.store.complete = async () => {
      throw Error("cache response lost");
    };
    await assert.rejects(h.call());
    await assert.rejects(h.call(), code("RETURN_OUTCOME_UNCERTAIN"));
    assert.equal(h.calls.rpc, 1);
    assert.equal(h.calls.upload, 1);
    assert.equal(h.calls.cleanup, 0);
  });
  it("claim storage failure never falls back to executing the return", async () => {
    const h = harness();
    h.store.claim = async () => {
      throw Error("database unavailable");
    };
    await assert.rejects(h.call());
    assert.equal(h.calls.upload, 0);
    assert.equal(h.calls.rpc, 0);
  });
  it("multipart explicitly accepts exactly one confirmed=true and rejects missing/false/duplicate", async () => {
    for (const values of [
      [],
      ["false"],
      ["TRUE"],
      ["1"],
      ["true", "true"],
      ["true", "false"],
      ["true"],
    ]) {
      const h = harness();
      const form = new FormData();
      for (const value of values) form.append("confirmed", value);
      form.append("returned_by", "KOMTING");
      const response = await handleStaffReturn(
        new Request("http://localhost/api/v1/staff/loans/return", {
          method: "POST",
          headers: { Authorization: "Bearer offline-token", "Idempotency-Key": "return_key_001" },
          body: form,
        }),
        Promise.resolve({ loanId: h.loanId }),
        { sessionDeps: session(h), serviceDeps: h.deps }
      );
      const valid = values.length === 1 && values[0] === "true";
      assert.equal(response.status, valid ? 200 : 400);
      assert.equal(h.calls.rpc, valid ? 1 : 0);
      const envelope = await response.json();
      assert.ok(envelope.meta.request_id);
      if (!valid) assert.equal(envelope.error.details[0].field, "confirmed");
    }
  });
  it("JSON requires a boolean, not the multipart string representation", async () => {
    for (const confirmed of [true, "true", false]) {
      const h = harness();
      const response = await handleStaffReturn(
        new Request("http://localhost/api/v1/staff/loans/return", {
          method: "POST",
          headers: {
            Authorization: "Bearer offline-token",
            "Content-Type": "application/json",
            "Idempotency-Key": "return_key_001",
          },
          body: JSON.stringify({ returned_by: "KOMTING", confirmed }),
        }),
        Promise.resolve({ loanId: h.loanId }),
        { sessionDeps: session(h), serviceDeps: h.deps }
      );
      assert.equal(response.status, confirmed === true ? 200 : 400);
    }
  });
});

describe("Return adapter boundaries (mock HTTP only)", () => {
  it("unique violation reads existing IN_PROGRESS, never grants ownership", async (t) => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
      calls++;
      if (init.method === "POST") {
        const body = JSON.parse(init.body as string);
        assert.equal(body.status, "IN_PROGRESS");
        assert.equal(body.response_status, null);
        return new Response(JSON.stringify({ code: "23505", message: "duplicate" }), {
          status: 409,
        });
      }
      assert.equal(init.method, "GET");
      return new Response(
        JSON.stringify({
          id: randomUUID(),
          request_hash: "abc",
          status: "IN_PROGRESS",
          response_status: null,
          response_body: null,
        }),
        { status: 200 }
      );
    });
    const result = await createSupabaseReturnExecutionStore().claim({
      actorUserId: null,
      route: "RETURN_LOAN:test",
      key: "execution",
      requestHash: "abc",
    });
    assert.equal(result.owned, false);
    assert.equal(result.record.status, "IN_PROGRESS");
    assert.equal(calls, 2);
  });
  it("database permission error fails closed instead of being treated as a cache miss", async (t) => {
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(JSON.stringify({ code: "42501", message: "permission denied" }), {
          status: 403,
        })
    );
    await assert.rejects(
      createSupabaseReturnExecutionStore().claim({
        actorUserId: null,
        route: "RETURN_LOAN:test",
        key: "execution",
        requestHash: "abc",
      }),
      code("RETURN_OUTCOME_UNCERTAIN")
    );
  });
  it("evidence uses caller's server-owned deterministic key and never upserts", async (t) => {
    const loanId = randomUUID();
    const storageKey = `evidence/${loanId}/return-${"a".repeat(64)}.jpg`;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      assert.ok(url.endsWith(storageKey));
      assert.equal(new Headers(init.headers).get("x-upsert"), "false");
      return new Response(JSON.stringify({ Key: storageKey }), { status: 200 });
    });
    const file = new File([new Uint8Array([255, 216, 255])], "test.jpg", { type: "image/jpeg" });
    assert.deepEqual(
      await createSupabaseEvidenceStorage().uploadEvidencePhoto({ loanId, file, storageKey }),
      { storageKey }
    );
  });
  it("distinguishes definitive Storage rejection from duplicate/server/transport ambiguity", async (t) => {
    let status = 403;
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(
          JSON.stringify({
            statusCode: String(status),
            error: "denied",
            message: "provider-private-detail",
          }),
          { status }
        )
    );
    const loanId = randomUUID();
    const file = new File([new Uint8Array([255, 216, 255])], "test.jpg", { type: "image/jpeg" });
    for (const nextStatus of [403, 409, 500]) {
      status = nextStatus;
      await assert.rejects(
        createSupabaseEvidenceStorage().uploadEvidencePhoto({ loanId, file }),
        (error) => {
          assert.ok(error instanceof AuthError);
          assert.equal(error instanceof EvidenceUploadRejectedError, status === 403);
          assert.equal(error.message.includes("provider-private-detail"), false);
          return true;
        }
      );
    }
  });
  it("cleanup errors are observable; provider details are not exposed", async (t) => {
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(
          JSON.stringify({ statusCode: 403, error: "denied", message: "private-provider-detail" }),
          { status: 403 }
        )
    );
    await assert.rejects(
      createSupabaseEvidenceStorage().deleteEvidencePhoto("evidence/test.jpg"),
      code("STORAGE_CLEANUP_FAILED")
    );
  });
});
