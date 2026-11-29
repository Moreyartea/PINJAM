import "server-only";

import type { ApiErrorPayload } from "@/lib/api/types";
import { AuthError } from "@/lib/auth/errors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export interface ReturnClaim {
  id: string;
  requestHash: string;
  status: "IN_PROGRESS" | "COMPLETED";
  responseStatus: number | null;
  responseBody: Json | null;
}

export interface ReturnClaimScope {
  actorUserId: string | null;
  route: string;
  key: string;
  requestHash: string;
}

/** Durable unique-index reservations, never an in-process mutex or a TTL lease. */
export interface ReturnExecutionStore {
  claim(scope: ReturnClaimScope): Promise<{ owned: boolean; record: ReturnClaim }>;
  complete(id: string, status: number, body: Json): Promise<void>;
  release(id: string): Promise<void>;
}

export class ReturnRollbackError extends AuthError {}

export function returnUncertain(): AuthError {
  return new AuthError({
    status: 503,
    code: "RETURN_OUTCOME_UNCERTAIN",
    message:
      "Hasil pengembalian belum dapat dipastikan. Periksa secara READ-ONLY; jangan gunakan key baru.",
  });
}

export function createSupabaseReturnExecutionStore(): ReturnExecutionStore {
  const admin = createSupabaseAdminClient();
  const columns = "id,request_hash,status,response_status,response_body";
  return {
    async claim(scope) {
      // These records must not be expired/reclaimed automatically: a lost HTTP
      // response does not prove that Storage or the return RPC rolled back.
      const { data, error } = await admin
        .from("idempotency_records")
        .insert({
          actor_user_id: scope.actorUserId,
          route_or_operation: scope.route,
          idempotency_key: scope.key,
          request_hash: scope.requestHash,
          status: "IN_PROGRESS",
          response_status: null,
          response_body: null,
          expires_at: "9999-12-31T00:00:00.000Z",
        })
        .select(columns)
        .single();
      let row = data;
      if (error) {
        if (error.code !== "23505") throw returnUncertain();
        let query = admin
          .from("idempotency_records")
          .select(columns)
          .eq("route_or_operation", scope.route)
          .eq("idempotency_key", scope.key);
        query = scope.actorUserId
          ? query.eq("actor_user_id", scope.actorUserId)
          : query.is("actor_user_id", null);
        const found = await query.single();
        if (found.error || !found.data) throw returnUncertain();
        row = found.data;
      }
      if (!row) throw returnUncertain();
      return {
        owned: !error,
        record: {
          id: row.id,
          requestHash: row.request_hash,
          status: row.status,
          responseStatus: row.response_status,
          responseBody: row.response_body,
        },
      };
    },
    async complete(id, status, body) {
      const { data, error } = await admin
        .from("idempotency_records")
        .update({
          status: "COMPLETED",
          response_status: status,
          response_body: body,
        })
        .eq("id", id)
        .eq("status", "IN_PROGRESS")
        .select("id")
        .single();
      if (error || !data) throw returnUncertain();
    },
    async release(id) {
      const { data, error } = await admin
        .from("idempotency_records")
        .delete()
        .eq("id", id)
        .eq("status", "IN_PROGRESS")
        .select("id")
        .single();
      if (error || !data) throw returnUncertain();
    },
  };
}

export async function withReturnExecution<T>(params: {
  store: ReturnExecutionStore;
  actorUserId: string;
  loanId: string;
  key: string;
  requestHash: string;
  execute: (allowRelease: () => void) => Promise<T>;
}): Promise<{ status: number; body: T }> {
  const { store, actorUserId, loanId, key, requestHash } = params;
  const claim = await store.claim({
    actorUserId,
    route: `POST /api/v1/staff/loans/${loanId}/return`,
    key,
    requestHash,
  });
  if (!claim.owned) {
    if (claim.record.requestHash !== requestHash) {
      throw new AuthError({
        status: 409,
        code: "IDEMPOTENCY_KEY_REUSED",
        message: "Idempotency key telah digunakan dengan payload yang berbeda.",
      });
    }
    if (
      claim.record.status !== "COMPLETED" ||
      claim.record.responseStatus === null ||
      claim.record.responseBody === null
    )
      throw returnUncertain();
    if (claim.record.responseStatus >= 400) {
      const body = claim.record.responseBody as unknown as { error: ApiErrorPayload };
      throw new AuthError({ status: claim.record.responseStatus, ...body.error });
    }
    return { status: claim.record.responseStatus, body: claim.record.responseBody as T };
  }

  // Covers concurrent different keys AND different STAFF/ADMIN actors for one loan.
  const fence = await store.claim({
    actorUserId: null,
    route: `RETURN_LOAN:${loanId}`,
    key: "execution",
    requestHash: claim.record.id,
  });
  if (!fence.owned) {
    const error = new AuthError({
      status: 409,
      code: "RETURN_ALREADY_CLAIMED",
      message: "Loan sudah memiliki proses pengembalian. Periksa status sebelum melanjutkan.",
    });
    await store.complete(claim.record.id, error.status, {
      error: { code: error.code, message: error.message },
    });
    throw error;
  }

  let releaseSafe = false;
  let body: T;
  try {
    body = await params.execute(() => {
      releaseSafe = true;
    });
  } catch (error) {
    // Only a definitive upload rejection or proven SQL rollback followed by
    // confirmed cleanup may release the loan fence. Never release on ambiguity.
    if (!releaseSafe) throw returnUncertain();
    const safeError =
      error instanceof ReturnRollbackError
        ? error
        : new AuthError({
            status: 503,
            code: "STORAGE_UPLOAD_FAILED",
            message:
              "Unggah foto gagal dan sudah dibersihkan. Gunakan key baru hanya setelah memeriksa status loan.",
          });
    await store.complete(claim.record.id, safeError.status, {
      error: {
        code: safeError.code,
        message: safeError.message,
        ...(safeError.details ? { details: safeError.details as unknown as Json } : {}),
      },
    });
    await store.release(fence.record.id);
    throw safeError;
  }
  // If this fails, retain BOTH reservations and evidence. Do not repeat the RPC.
  await store.complete(claim.record.id, 200, body as unknown as Json);
  return { status: 200, body };
}
