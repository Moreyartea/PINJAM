import { randomUUID } from "node:crypto";
import type { ReturnClaim, ReturnExecutionStore } from "@/lib/loans/return-idempotency";

// Models the existing PostgreSQL unique scope (including the NULL/SYSTEM actor).
export function memoryReturnStore(): ReturnExecutionStore {
  const rows = new Map<string, ReturnClaim>();
  return {
    async claim(scope) {
      const key = JSON.stringify([scope.actorUserId, scope.route, scope.key]);
      const existing = rows.get(key);
      if (existing) return { owned: false, record: { ...existing } };
      const record: ReturnClaim = {
        id: randomUUID(),
        requestHash: scope.requestHash,
        status: "IN_PROGRESS",
        responseStatus: null,
        responseBody: null,
      };
      rows.set(key, record);
      return { owned: true, record: { ...record } };
    },
    async complete(id, status, body) {
      const row = [...rows.values()].find((row) => row.id === id);
      if (!row || row.status !== "IN_PROGRESS") throw Error("missing claim");
      Object.assign(row, { status: "COMPLETED", responseStatus: status, responseBody: body });
    },
    async release(id) {
      const found = [...rows.entries()].find(([, row]) => row.id === id);
      if (!found) throw Error("missing fence");
      rows.delete(found[0]);
    },
  };
}
