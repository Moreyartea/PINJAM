import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import type { SessionDependencies } from "@/lib/auth/session";
import {
  validateLatePickup,
  confirmLatePickup,
  previewLatePickup,
  createLatePickupRepository,
  mapLateDatabaseError,
  type LatePickupRepository,
} from "@/lib/loans/late-pickup-service";
import { latePickupRequest } from "@/lib/loans/late-pickup-http";
import { validateScannedQr, hashQrPayload, type QrTokenRepository } from "@/lib/qr/qr-service";
const id = "11111111-1111-4111-8111-111111111111";
const rawQr = "synthetic-possession-proof";
const body = () => ({
  reason: "Memeriksa unit sebelum pickup terlambat.",
  confirmed: true,
  qr_payload: rawQr,
  received_by: "KOMTING",
});
function ctx(
  role: "ADMIN" | "STAFF" | "KOMTING" = "ADMIN",
  status: "ACTIVE" | "INACTIVE" = "ACTIVE"
): AuthenticatedUserContext {
  const rawUser = {
    id,
    auth_provider_user_id: id,
    email: "local@example.test",
    full_name: "Local",
    role,
    account_status: status,
    created_at: "2026-11-28T00:00Z",
    updated_at: "2026-11-28T00:00Z",
  };
  return {
    authUserId: id,
    rawUser,
    user: { ...rawUser, komting_assignment: null },
    komtingAssignment: null,
  };
}
function auth(
  role: "ADMIN" | "STAFF" | "KOMTING" = "ADMIN",
  status: "ACTIVE" | "INACTIVE" = "ACTIVE",
  valid = true
): SessionDependencies {
  const u = ctx(role, status).rawUser;
  const client = {
    auth: {
      getUser: async () => ({ data: { user: valid ? { id, email: u.email } : null }, error: null }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => {
        throw Error("must not login");
      },
    },
  };
  return {
    createServerClient: async () => client,
    createBearerClient: () => client,
    userRepository: {
      findByAuthProviderUserId: async () => u,
      findActiveKomtingAssignment: async () => null,
      linkUnlinkedUserByEmail: async () => {
        throw Error("no relink");
      },
      updateEmail: async () => {
        throw Error("no update");
      },
    },
  };
}
function harness() {
  const calls: unknown[][] = [];
  const repo: LatePickupRepository = {
    preview: async (...args) => {
      calls.push(args);
      return {
        booking_id: id,
        eligible: false,
        reasons: ["QR_EXPIRED"],
        requires_confirmation: true,
        server_time: "2026-11-28T00:00Z",
      };
    },
    confirm: async (...args) => {
      calls.push(args);
      return {
        booking: { id, status: "FULFILLED" },
        loan: { id, status: "ACTIVE", picked_up_at: "now" },
        projector: { id, physical_status: "BORROWED" },
        authorization: {
          id,
          mode: "IMMEDIATE_SINGLE_USE",
          authorized_at: "now",
          consumed_at: "now",
        },
        audit_log_ids: [id, id],
      };
    },
  };
  return { repo, calls };
}
const code = (value: string) => (err: unknown) => err instanceof AuthError && err.code === value;
describe("ADMIN late pickup service/HTTP", () => {
  it("normalizes metadata and requires real confirmation", () => {
    assert.equal(
      validateLatePickup({ ...body(), note: "   ", reason: " " + body().reason + " " }).note,
      null
    );
    for (const patch of [
      { confirmed: false },
      { reason: "short" },
      { reason: " ".repeat(20) },
      { received_by: "OTHER" },
      { received_by: "REPRESENTATIVE" },
      { representative_name: "wrong for KOMTING" },
      { qr_payload: "" },
      { note: "x".repeat(2001) },
      { override: true },
      { actor: id },
    ])
      assert.throws(() => validateLatePickup({ ...body(), ...patch }), code("INVALID_REQUEST"));
  });
  it("passes hash only to the single atomic RPC with original actor/key", async () => {
    const h = harness();
    await confirmLatePickup(ctx(), id, body(), "late_0001", "req_test", h.repo);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0]![3], hashQrPayload(rawQr));
    assert.ok(!JSON.stringify(h.calls).includes(rawQr));
  });
  for (const role of ["STAFF", "KOMTING"] as const)
    it(`denies ${role}`, async () => {
      const h = harness();
      await assert.rejects(
        () => confirmLatePickup(ctx(role), id, body(), "late_0001", "req", h.repo),
        code("FORBIDDEN")
      );
      assert.equal(h.calls.length, 0);
    });
  it("denies inactive ADMIN, malformed UUID and absent idempotency key", async () => {
    const h = harness();
    await assert.rejects(
      () => confirmLatePickup(ctx("ADMIN", "INACTIVE"), id, body(), "late_0001", "req", h.repo),
      code("ACCOUNT_NOT_ACTIVE")
    );
    await assert.rejects(
      () => confirmLatePickup(ctx(), id, body(), null, "req", h.repo),
      code("INVALID_REQUEST")
    );
    await assert.rejects(() => previewLatePickup(ctx(), "not_uuid", { qr_payload: rawQr }, h.repo));
    assert.equal(h.calls.length, 0);
  });
  it("preview ineligible is data, not a mutation/error", async () => {
    const h = harness();
    const r = await previewLatePickup(ctx(), id, { qr_payload: rawQr }, h.repo);
    assert.equal(r.eligible, false);
    assert.deepEqual(r.reasons, ["QR_EXPIRED"]);
    assert.equal(h.calls.length, 1);
  });
  const req = (preview = false, headers: Record<string, string> = {}) =>
    new Request(
      "http://localhost:3000/api/v1/admin/bookings/" +
        id +
        "/late-pickup" +
        (preview ? "/preview" : ""),
      {
        method: "POST",
        headers: {
          authorization: "Bearer synthetic",
          origin: "http://localhost:3000",
          "content-type": "application/json",
          "Idempotency-Key": "late_0001",
          ...headers,
        },
        body: JSON.stringify(preview ? { qr_payload: rawQr } : body()),
      }
    );
  it("HTTP POST and read-only POST preview use no-store envelopes", async () => {
    for (const preview of [false, true]) {
      const h = harness();
      const r = await latePickupRequest(req(preview), id, preview, {
        sessionDeps: auth(),
        repository: h.repo,
      });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("Cache-Control"), "no-store");
      assert.ok((await r.json()).meta.request_id);
      assert.equal(h.calls.length, 1);
    }
  });
  it("HTTP guards authenticate and reject cross origin/body excess", async () => {
    const h = harness();
    for (const deps of [auth("STAFF"), auth("ADMIN", "INACTIVE")])
      assert.equal(
        (await latePickupRequest(req(), id, false, { sessionDeps: deps, repository: h.repo }))
          .status,
        403
      );
    assert.equal(
      (
        await latePickupRequest(req(), id, false, {
          sessionDeps: auth("ADMIN", "ACTIVE", false),
          repository: h.repo,
        })
      ).status,
      401
    );
    assert.equal(
      (
        await latePickupRequest(req(false, { origin: "https://other.invalid" }), id, false, {
          sessionDeps: auth(),
          repository: h.repo,
        })
      ).status,
      403
    );
    const big = req();
    const large = new Request(big.url, {
      method: "POST",
      headers: big.headers,
      body: "x".repeat(70000),
    });
    assert.equal(
      (await latePickupRequest(large, id, false, { sessionDeps: auth(), repository: h.repo }))
        .status,
      400
    );
    assert.equal(h.calls.length, 0);
  });
  for (const value of [
    "LATE_PICKUP_WINDOW_CLOSED",
    "LATE_PICKUP_NOT_ELIGIBLE",
    "KOMTING_ASSIGNMENT_REQUIRED",
    "BOOKING_CONFLICT",
    "QR_EXPIRED",
    "IDEMPOTENCY_KEY_REUSED",
  ])
    it(`maps ${value} safely`, () =>
      assert.throws(
        () => mapLateDatabaseError({ message: "PINJAM_LATE:" + value + " private details" }),
        (e) => code(value)(e) && !(e as Error).message.includes("private")
      ));
  it("RPC unavailable and lost replies never cause REST fallback/retry", async () => {
    let count = 0;
    const db = {
      rpc: () => {
        count++;
        return {
          abortSignal: () =>
            Promise.resolve({ data: null, error: { code: "PGRST202", message: "private" } }),
        };
      },
    } as unknown as NonNullable<Parameters<typeof createLatePickupRepository>[0]>;
    const h = createLatePickupRepository(db);
    await assert.rejects(
      () => confirmLatePickup(ctx(), id, body(), "late_0001", "req", h),
      code("TRANSACTION_SERVICE_UNAVAILABLE")
    );
    assert.equal(count, 1);
  });
});
describe("Expired QR action binding regression", () => {
  const token = {
    id,
    booking_id: id,
    loan_id: id,
    token_hash: hashQrPayload(rawQr),
    scope: "PICKUP_AND_RETURN",
    expires_at: "2020-01-01T00:00Z",
    pickup_used_at: "2020-01-01T00:01Z",
    return_used_at: null,
    revoked_at: null,
    booking: {
      id,
      booking_code: "LOCAL",
      status: "FULFILLED",
      komting_id: id,
      projector_id: id,
      pickup_window_start_at: "2020-01-01T00:00Z",
      pickup_window_end_at: "2020-01-01T00:01Z",
    },
    komting: { id, full_name: "Local" },
    projector: { id, name: "Unit", physical_status: "BORROWED" },
  };
  const repo = (patch = {}, binding = true) =>
    ({
      findTokenWithDetailsByHash: async () => ({ ...token, ...patch }),
      hasActiveLoanBinding: async () => binding,
    }) as unknown as QrTokenRepository;
  it("accepts RETURN with expired original QR only for ACTIVE bound loan", async () => {
    assert.equal(
      (
        await validateScannedQr(
          { qrPayload: rawQr, action: "RETURN", requestId: "req" },
          { repository: repo() }
        )
      ).valid,
      true
    );
    await assert.rejects(
      () =>
        validateScannedQr(
          { qrPayload: rawQr, action: "RETURN", requestId: "req" },
          { repository: repo({}, false) }
        ),
      code("LOAN_NOT_ACTIVE")
    );
  });
  it("never accepts revoked, completed or wrong-scope QR", async () => {
    for (const patch of [
      { revoked_at: "2020-01-01T00:00Z" },
      { return_used_at: "2020-01-01T00:00Z" },
      { scope: "PICKUP" },
    ])
      await assert.rejects(() =>
        validateScannedQr(
          { qrPayload: rawQr, action: "RETURN", requestId: "req" },
          { repository: repo(patch) }
        )
      );
  });
  it("expired PICKUP still rejected on normal scanner", async () => {
    await assert.rejects(
      () =>
        validateScannedQr(
          { qrPayload: rawQr, action: "PICKUP", requestId: "req" },
          { repository: repo() }
        ),
      code("QR_EXPIRED")
    );
  });
});
