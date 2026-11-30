import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthError } from "@/lib/auth/errors";
import {
  createSupabaseMaintenanceRepository,
  decodeMaintenanceRpc,
  startStaffMaintenance,
} from "@/lib/maintenance/maintenance-service";
import { createSupabaseReturnRepository } from "@/lib/loans/return-service";
import { ReturnRollbackError } from "@/lib/loans/return-idempotency";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://placeholder-test.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "dummy-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service-role-key";
const id = "11111111-1111-4111-8111-111111111111";
const row = {
  id,
  projector_id: id,
  reason: "Maintenance reason",
  note: null,
  status: "IN_PROGRESS",
  started_at: "2026-11-29T00:00Z",
  resolution_note: null,
  completed_at: null,
};
function client(reply: unknown, calls: { name: string; args: unknown }[], reject = false) {
  return {
    from() {
      throw Error("No REST DML fallback allowed");
    },
    rpc(name: string, args: unknown) {
      calls.push({ name, args });
      return {
        abortSignal() {
          return reject ? Promise.reject(Error("transport")) : Promise.resolve(reply);
        },
      };
    },
  } as unknown as NonNullable<Parameters<typeof createSupabaseMaintenanceRepository>[0]>;
}
const params = {
  projectorId: id,
  reason: "Maintenance reason",
  staffUserId: id,
  staffRole: "STAFF" as const,
  staffGeneration: 3,
  requestId: "req",
  note: null,
};
describe("atomic maintenance adapter", () => {
  it("uses one start RPC with server actor and generation; no REST writes", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const r = await createSupabaseMaintenanceRepository(
      client({ data: row, error: null }, calls)
    ).startMaintenance(params);
    assert.equal(r.id, id);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      name: "rpc_staff_start_maintenance",
      args: {
        p_projector: id,
        p_actor: id,
        p_reason: params.reason,
        p_note: null,
        p_request: "req",
        p_generation: 3,
      },
    });
  });
  it("uses one completion RPC with the existing set_available contract", async () => {
    const calls: { name: string; args: unknown }[] = [];
    await createSupabaseMaintenanceRepository(
      client({ data: { ...row, status: "COMPLETED" }, error: null }, calls)
    ).completeMaintenance({
      maintenanceId: id,
      resolutionNote: "Unit checked",
      setProjectorAvailable: false,
      staffUserId: id,
      staffRole: "ADMIN",
      requestId: "req",
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.name, "rpc_staff_complete_maintenance");
    assert.equal((calls[0]?.args as { p_available: boolean }).p_available, false);
  });
  it("fails missing RPC without REST fallback", async () => {
    const calls: { name: string; args: unknown }[] = [];
    await assert.rejects(
      () =>
        createSupabaseMaintenanceRepository(
          client({ data: null, error: { code: "PGRST202", message: "internal schema" } }, calls)
        ).startMaintenance(params),
      (e: unknown) =>
        e instanceof AuthError && e.status === 503 && e.code === "TRANSACTION_SERVICE_UNAVAILABLE"
    );
    assert.equal(calls.length, 1);
  });
  it("does not retry or claim success on ambiguous transport/empty replies", async () => {
    const calls: { name: string; args: unknown }[] = [];
    await assert.rejects(
      () => createSupabaseMaintenanceRepository(client(null, calls, true)).startMaintenance(params),
      (e: unknown) => e instanceof AuthError && e.code === "TRANSACTION_OUTCOME_UNKNOWN"
    );
    assert.equal(calls.length, 1);
    assert.throws(
      () => decodeMaintenanceRpc(null, null),
      (e: unknown) => e instanceof AuthError && e.code === "TRANSACTION_OUTCOME_UNKNOWN"
    );
  });
  it("maps actual PostgreSQL aborts to conflict and redacts internal errors", () => {
    for (const code of ["55P03", "40P01", "40001"])
      assert.throws(
        () => decodeMaintenanceRpc(null, { code, message: "internal lock details" }),
        (e: unknown) =>
          e instanceof AuthError &&
          e.status === 409 &&
          e.code === "TRANSACTION_CONFLICT" &&
          !e.message.includes("internal")
      );
    assert.throws(
      () => decodeMaintenanceRpc(null, { code: "23514", message: "internal table row" }),
      (e: unknown) =>
        e instanceof AuthError && e.code === "DATABASE_ERROR" && !e.message.includes("internal")
    );
  });
  it("keeps statement-timeout outcomes conservative instead of automatically retrying", () => {
    assert.throws(
      () => decodeMaintenanceRpc(null, { code: "57014", message: "query cancelled" }),
      (e: unknown) =>
        e instanceof AuthError && e.status === 503 && e.code === "TRANSACTION_OUTCOME_UNKNOWN"
    );
  });
  it("maps actor, status and domain rejection safely", () => {
    for (const [code, status] of [
      ["FORBIDDEN", 403],
      ["PROJECTOR_NOT_FOUND", 404],
      ["MAINTENANCE_ALREADY_ACTIVE", 409],
      ["MAINTENANCE_ALREADY_COMPLETED", 409],
    ] as const)
      assert.throws(
        () => decodeMaintenanceRpc(null, { code: "P0001", message: `PINJAM_MAINTENANCE:${code}` }),
        (e: unknown) => e instanceof AuthError && e.code === code && e.status === status
      );
  });
  it("rejects a non-operational caller at the service boundary", async () => {
    const context = {
      user: { role: "KOMTING", account_status: "ACTIVE" },
    } as AuthenticatedUserContext;
    await assert.rejects(
      () =>
        startStaffMaintenance(context, id, { reason: "Valid reason" }, "req", {
          repository: {} as never,
        }),
      (e: unknown) => e instanceof AuthError && e.status === 403
    );
  });
  it("treats a return lock rejection as a definite rollback, preserving return idempotency cleanup semantics", async (t) => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      calls++;
      assert.ok(String(input).endsWith("/rest/v1/rpc/rpc_staff_confirm_return"));
      return new Response(
        JSON.stringify({
          code: "55P03",
          message: "could not obtain lock",
          details: null,
          hint: null,
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      );
    });
    await assert.rejects(
      () =>
        createSupabaseReturnRepository().confirmReturnAtomic({
          loanId: id,
          staffUserId: id,
          qrPayloadHash: "a".repeat(64),
          returnedBy: "KOMTING",
          requestId: "req",
        }),
      (e: unknown) =>
        e instanceof ReturnRollbackError && e.status === 409 && e.code === "TRANSACTION_CONFLICT"
    );
    assert.equal(calls, 1);
  });
});
