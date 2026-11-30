import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import {
  createSupabaseProjectorRepository,
  createProjector,
  updateProjector,
} from "@/lib/projectors/projector-service";
const id = "11111111-1111-4111-8111-111111111111";
const row = {
  id,
  asset_code: "PRJ-UAT",
  name: "Projector",
  brand: null,
  model: null,
  physical_status: "AVAILABLE",
  is_active: true,
  created_at: "2026-11-29T00:00Z",
  updated_at: "2026-11-29T00:00Z",
};
type Call = { name: string; args: Record<string, unknown> };
function client(reply: unknown, calls: Call[], reject = false) {
  return {
    from() {
      throw Error("REST writes are forbidden");
    },
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      return {
        abortSignal() {
          return reject ? Promise.reject(Error("transport")) : Promise.resolve(reply);
        },
      };
    },
  } as unknown as Parameters<typeof createSupabaseProjectorRepository>[0];
}
const create = {
  assetCode: "PRJ-UAT",
  name: "Projector",
  brand: null,
  model: null,
  actorUserId: id,
  actorRole: "ADMIN" as const,
  requestId: "req",
};
describe("atomic inventory adapter and service boundaries", () => {
  it("creates using exactly one RPC with actor UUID and no client-supplied role", async () => {
    const calls: Call[] = [];
    const result = await createSupabaseProjectorRepository(
      client({ data: row, error: null }, calls)
    ).createProjector(create);
    assert.equal(result.id, id);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      name: "rpc_admin_create_projector",
      args: {
        p_actor: id,
        p_asset_code: "PRJ-UAT",
        p_name: "Projector",
        p_brand: null,
        p_model: null,
        p_request: "req",
      },
    });
  });
  it("edits through one RPC without a stale REST before-read or compensating DML", async () => {
    const calls: Call[] = [];
    const result = await createSupabaseProjectorRepository(
      client({ data: { ...row, name: "Renamed" }, error: null }, calls)
    ).updateProjector({
      projectorId: id,
      patch: { name: "Renamed", brand: null },
      actorUserId: id,
      actorRole: "ADMIN",
      requestId: "edit",
    });
    assert.equal(result?.name, "Renamed");
    assert.deepEqual(calls, [
      {
        name: "rpc_admin_update_projector",
        args: {
          p_projector: id,
          p_actor: id,
          p_patch: { name: "Renamed", brand: null },
          p_request: "edit",
        },
      },
    ]);
  });
  it("fails closed when RPC is unavailable, without REST fallback", async () => {
    const calls: Call[] = [];
    await assert.rejects(
      () =>
        createSupabaseProjectorRepository(
          client({ data: null, error: { code: "PGRST202", message: "internal schema" } }, calls)
        ).createProjector(create),
      (e: unknown) =>
        e instanceof AuthError && e.status === 503 && e.code === "TRANSACTION_SERVICE_UNAVAILABLE"
    );
    assert.equal(calls.length, 1);
  });
  it("does not retry or report success on transport, timeout or empty reply", async () => {
    const calls: Call[] = [];
    await assert.rejects(
      () => createSupabaseProjectorRepository(client(null, calls, true)).createProjector(create),
      (e: unknown) => e instanceof AuthError && e.code === "TRANSACTION_OUTCOME_UNKNOWN"
    );
    assert.equal(calls.length, 1);
    for (const reply of [
      { data: null, error: null },
      { data: { id: null }, error: null },
      { data: null, error: { code: "57014", message: "query canceled" } },
    ]) {
      await assert.rejects(
        () => createSupabaseProjectorRepository(client(reply, [])).createProjector(create),
        (e: unknown) =>
          e instanceof AuthError && e.status === 503 && e.code === "TRANSACTION_OUTCOME_UNKNOWN"
      );
    }
  });
  it("maps audit failure safely and never returns the row as success", async () => {
    const calls: Call[] = [];
    await assert.rejects(
      () =>
        createSupabaseProjectorRepository(
          client(
            {
              data: null,
              error: { code: "P0001", message: "INJECTED_AUDIT_FAILURE private details" },
            },
            calls
          )
        ).createProjector(create),
      (e: unknown) => e instanceof AuthError && e.status === 500 && !e.message.includes("private")
    );
    assert.equal(calls.length, 1);
    await assert.rejects(
      () =>
        createSupabaseProjectorRepository(
          client({ data: null, error: { code: "23505", message: "audit_unique_constraint" } }, [])
        ).createProjector(create),
      (e: unknown) => e instanceof AuthError && e.status === 500 && e.code === "INTERNAL_ERROR"
    );
  });
  it("preserves duplicate asset and missing projector errors", async () => {
    for (const [error, status, code] of [
      [{ code: "23505", message: "uq_projectors_asset_code_lower" }, 409, "INVALID_REQUEST"],
      [{ code: "P0001", message: "PINJAM_ERR:PROJECTOR_NOT_FOUND" }, 404, "PROJECTOR_NOT_FOUND"],
      [{ code: "P0001", message: "PINJAM_INVENTORY:FORBIDDEN" }, 403, "FORBIDDEN"],
      [{ code: "55P03", message: "could not obtain lock" }, 409, "TRANSACTION_CONFLICT"],
    ] as const)
      await assert.rejects(
        () =>
          createSupabaseProjectorRepository(client({ data: null, error }, [])).updateProjector({
            projectorId: id,
            patch: { name: "Name" },
            actorUserId: id,
            actorRole: "ADMIN",
            requestId: "req",
          }),
        (e: unknown) => e instanceof AuthError && e.status === status && e.code === code
      );
  });
  it("rejects STAFF, KOMTING and inactive ADMIN at the service boundary", async () => {
    for (const [role, account_status] of [
      ["STAFF", "ACTIVE"],
      ["KOMTING", "ACTIVE"],
      ["ADMIN", "INACTIVE"],
    ]) {
      const context = { user: { role, account_status } } as AuthenticatedUserContext;
      await assert.rejects(
        () => createProjector(context, { asset_code: "UAT", name: "Name" }, "req"),
        (e: unknown) => e instanceof AuthError && e.status === 403
      );
      await assert.rejects(
        () => updateProjector(context, id, { name: "Name" }, "req"),
        (e: unknown) => e instanceof AuthError && e.status === 403
      );
    }
  });
  it("preserves validation and rejects lifecycle/role fields before repository execution", async () => {
    const context = {
      user: { id, role: "ADMIN", account_status: "ACTIVE" },
    } as AuthenticatedUserContext;
    await assert.rejects(
      () =>
        createProjector(
          context,
          { asset_code: "UAT", name: "Name", physical_status: "BORROWED" },
          "req"
        ),
      (e: unknown) => e instanceof AuthError && e.status === 400
    );
    await assert.rejects(
      () => updateProjector(context, id, { asset_code: "NEW" }, "req"),
      (e: unknown) => e instanceof AuthError && e.status === 400
    );
    await assert.rejects(
      () => updateProjector(context, id, { name: " " }, "req"),
      (e: unknown) => e instanceof AuthError && e.status === 422
    );
    await assert.rejects(
      () => createProjector(context, { asset_code: "X".repeat(65), name: "Name" }, "req"),
      (e: unknown) => e instanceof AuthError && e.status === 422
    );
  });
});
