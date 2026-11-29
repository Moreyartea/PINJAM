import "server-only";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { parseUuidParam } from "@/lib/http/request";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

import {
  correctionFields,
  type CorrectionField,
  type CorrectionPayload,
  type CorrectionContext,
  type CorrectionResult,
} from "@/types/transaction-corrections";
export type {
  CorrectionField,
  CorrectionPayload,
  CorrectionContext,
  CorrectionResult,
} from "@/types/transaction-corrections";
export interface CorrectionRepository {
  context(loanId: string, actor: string): Promise<CorrectionContext>;
  correct(
    loanId: string,
    actor: string,
    payload: CorrectionPayload,
    key: string,
    requestId: string
  ): Promise<CorrectionResult>;
}
const statuses: Record<string, number> = {
  INVALID_REQUEST: 400,
  FORBIDDEN: 403,
  ACCOUNT_NOT_ACTIVE: 403,
  TRANSACTION_NOT_FOUND: 404,
  CORRECTION_FIELD_NOT_ALLOWED: 422,
  CORRECTION_NOT_ALLOWED: 409,
  CORRECTION_CONFLICT: 409,
  CORRECTION_NO_CHANGE: 409,
  TRANSACTION_CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  IDEMPOTENCY_KEY_EXPIRED: 409,
};
export function correctionError(code: string, field?: string, reason?: string): AuthError {
  return new AuthError({
    status: statuses[code] ?? 500,
    code,
    message:
      (
        {
          INVALID_REQUEST: "Permintaan koreksi tidak valid.",
          FORBIDDEN: "Hanya ADMIN yang boleh melakukan koreksi.",
          ACCOUNT_NOT_ACTIVE: "Akun ADMIN tidak aktif.",
          TRANSACTION_NOT_FOUND: "Transaksi loan tidak ditemukan.",
          CORRECTION_FIELD_NOT_ALLOWED: "Field tidak diizinkan untuk dikoreksi.",
          CORRECTION_NOT_ALLOWED: "Field tidak dapat dikoreksi pada kondisi transaksi ini.",
          CORRECTION_CONFLICT: "Nilai sudah berubah. Muat ulang context sebelum mengoreksi.",
          CORRECTION_NO_CHANGE: "Nilai baru sama dengan nilai yang tersimpan.",
          TRANSACTION_CONFLICT:
            "Transaksi berkonflik. Muat ulang context sebelum mencoba kembali dengan key yang sama.",
          IDEMPOTENCY_KEY_REUSED: "Idempotency-Key sudah digunakan untuk payload berbeda.",
          IDEMPOTENCY_KEY_EXPIRED:
            "Idempotency-Key kedaluwarsa. Periksa transaksi sebelum tindakan baru.",
        } as Record<string, string>
      )[code] ?? "Koreksi transaksi gagal.",
    details: field ? [{ field, reason: reason ?? "INVALID" }] : undefined,
  });
}
export function mapCorrectionDatabaseError(error: { code?: string; message?: string }): never {
  const code = error.message?.match(/PINJAM_CORRECTION:([A-Z_]+)/)?.[1];
  if (code && code in statuses) throw correctionError(code);
  if (["40001", "40P01", "55P03", "57014", "23505", "23514"].includes(error.code ?? ""))
    throw new AuthError({
      status: 409,
      code: "TRANSACTION_CONFLICT",
      message: "Transaksi berkonflik. Muat ulang data sebelum mencoba dengan key yang sama.",
    });
  if (["PGRST202", "42883"].includes(error.code ?? ""))
    throw new AuthError({
      status: 503,
      code: "TRANSACTION_SERVICE_UNAVAILABLE",
      message: "Layanan koreksi belum tersedia.",
    });
  throw new AuthError({
    status: 500,
    code: "DATABASE_ERROR",
    message: "Gagal memproses koreksi transaksi.",
  });
}
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(value, k))
  )
    throw correctionError("INVALID_REQUEST");
  return value as Record<string, unknown>;
}
const length = (s: string) => Array.from(s).length;
export function validateCorrection(value: unknown): CorrectionPayload {
  const body = object(value, ["reason", "correction"]);
  if (typeof body.reason !== "string" || body.reason.includes("\0") || !body.reason.isWellFormed())
    throw correctionError("INVALID_REQUEST", "reason", "INVALID_TYPE");
  const reason = body.reason.trim();
  if (length(reason) < 10 || length(reason) > 1000)
    throw correctionError("INVALID_REQUEST", "reason", "LENGTH_10_1000");
  const c = object(body.correction, ["field", "expected_value", "new_value"]);
  if (!correctionFields.includes(c.field as CorrectionField))
    throw correctionError("CORRECTION_FIELD_NOT_ALLOWED");
  for (const key of ["expected_value", "new_value"]) {
    const v = c[key];
    if (v !== null && (typeof v !== "string" || v.includes("\0") || !v.isWellFormed()))
      throw correctionError("INVALID_REQUEST", `correction.${key}`, "STRING_OR_NULL_REQUIRED");
  }
  const field = c.field as CorrectionField;
  const note = field === "return_inspections.note";
  const newValue = typeof c.new_value === "string" ? c.new_value.trim() || null : null;
  if ((!note && newValue === null) || (newValue !== null && length(newValue) > (note ? 2000 : 255)))
    throw correctionError(
      "INVALID_REQUEST",
      "correction.new_value",
      note ? "MAX_2000" : "LENGTH_1_255"
    );
  return {
    reason,
    correction: { field, expected_value: c.expected_value as string | null, new_value: newValue },
  };
}
export function validateCorrectionKey(key: string | null): string {
  if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key))
    throw correctionError("INVALID_REQUEST", "Idempotency-Key", "REQUIRED_8_128");
  return key;
}
export function requireCorrectionAdmin(context: AuthenticatedUserContext) {
  if (context.user.role !== "ADMIN" || context.rawUser.role !== "ADMIN")
    throw correctionError("FORBIDDEN");
  if (context.rawUser.account_status !== "ACTIVE" || context.user.account_status !== "ACTIVE")
    throw correctionError("ACCOUNT_NOT_ACTIVE");
}
export function createCorrectionRepository(db = createSupabaseAdminClient()): CorrectionRepository {
  return {
    async context(loanId, actor) {
      const { data, error } = await db.rpc("rpc_admin_transaction_correction_context", {
        p_loan_id: loanId,
        p_actor: actor,
      });
      if (error) mapCorrectionDatabaseError(error);
      if (!data) throw correctionError("TRANSACTION_NOT_FOUND");
      return data as unknown as CorrectionContext;
    },
    async correct(loanId, actor, payload, key, requestId) {
      const { data, error } = await db.rpc("rpc_admin_correct_transaction", {
        p_loan_id: loanId,
        p_actor: actor,
        p_payload: payload as unknown as Json,
        p_key: key,
        p_request_id: requestId,
      });
      if (error) mapCorrectionDatabaseError(error);
      if (!data)
        throw new AuthError({
          status: 503,
          code: "TRANSACTION_SERVICE_UNAVAILABLE",
          message: "Hasil koreksi tidak tersedia; periksa transaksi dan gunakan key yang sama.",
        });
      return data as unknown as CorrectionResult;
    },
  };
}
export async function getCorrectionContext(
  context: AuthenticatedUserContext,
  id: string,
  repository?: CorrectionRepository
) {
  requireCorrectionAdmin(context);
  return (repository ?? createCorrectionRepository()).context(
    parseUuidParam(id, "transaction_id"),
    context.user.id
  );
}
export async function correctTransaction(
  context: AuthenticatedUserContext,
  id: string,
  body: unknown,
  key: string | null,
  requestId: string,
  repository?: CorrectionRepository
) {
  requireCorrectionAdmin(context);
  const loanId = parseUuidParam(id, "transaction_id"),
    payload = validateCorrection(body),
    cleanKey = validateCorrectionKey(key);
  // No JS pre-read/no fallback DML: replay and CAS are resolved inside one RPC.
  return (repository ?? createCorrectionRepository()).correct(
    loanId,
    context.user.id,
    payload,
    cleanKey,
    requestId
  );
}
