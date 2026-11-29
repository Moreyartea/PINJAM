import "server-only";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import {
  requireCorrectionAdmin,
  validateCorrectionKey,
} from "@/lib/admin/transaction-correction-service";
import { parseUuidParam } from "@/lib/http/request";
import { hashQrPayload } from "@/lib/qr/qr-service";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { LatePickupPayload, LatePickupPreview, LatePickupResult } from "@/types/late-pickup";
export interface LatePickupRepository {
  preview(id: string, actor: string, hash: string): Promise<LatePickupPreview>;
  confirm(
    id: string,
    actor: string,
    payload: Omit<LatePickupPayload, "qr_payload">,
    hash: string,
    key: string,
    requestId: string
  ): Promise<LatePickupResult>;
}
const codes: Record<string, number> = {
  INVALID_REQUEST: 400,
  FORBIDDEN: 403,
  ACCOUNT_NOT_ACTIVE: 403,
  KOMTING_ASSIGNMENT_REQUIRED: 403,
  BOOKING_NOT_FOUND: 404,
  LATE_PICKUP_NOT_ELIGIBLE: 409,
  LATE_PICKUP_WINDOW_CLOSED: 409,
  ACTIVE_LOAN_EXISTS: 409,
  ACTIVE_BOOKING_EXISTS: 409,
  PROJECTOR_NOT_AVAILABLE: 409,
  BOOKING_CONFLICT: 409,
  QR_INVALID: 422,
  QR_EXPIRED: 422,
  QR_ACTION_MISMATCH: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  IDEMPOTENCY_KEY_EXPIRED: 409,
  TRANSACTION_CONFLICT: 409,
};
export function lateError(code: string) {
  return new AuthError({
    status: codes[code] ?? 500,
    code,
    message:
      (
        {
          LATE_PICKUP_NOT_ELIGIBLE: "Booking tidak memenuhi syarat pickup terlambat.",
          LATE_PICKUP_WINDOW_CLOSED: "Batas pickup terlambat sudah ditutup.",
          QR_EXPIRED: "QR telah dicabut.",
          QR_INVALID: "QR tidak cocok dengan booking.",
          QR_ACTION_MISMATCH: "QR atau booking sudah diproses.",
        } as Record<string, string>
      )[code] ?? "Pickup terlambat ditolak. Muat ulang eligibility dan periksa kode error.",
  });
}
export function mapLateDatabaseError(error: { code?: string; message?: string }): never {
  const code = error.message?.match(/PINJAM_LATE:([A-Z_]+)/)?.[1];
  if (code && Object.hasOwn(codes, code)) throw lateError(code);
  if (["40P01", "40001", "55P03", "57014", "23505", "23514"].includes(error.code ?? ""))
    throw lateError("TRANSACTION_CONFLICT");
  if (["PGRST202", "42883"].includes(error.code ?? ""))
    throw new AuthError({
      status: 503,
      code: "TRANSACTION_SERVICE_UNAVAILABLE",
      message: "RPC late pickup belum tersedia.",
    });
  throw new AuthError({
    status: 500,
    code: "DATABASE_ERROR",
    message: "Gagal memproses late pickup.",
  });
}
function record(value: unknown, required: string[], optional: string[] = []) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !required.every((k) => Object.hasOwn(value, k)) ||
    Object.keys(value).some((k) => ![...required, ...optional].includes(k))
  )
    throw lateError("INVALID_REQUEST");
  return value as Record<string, unknown>;
}
function text(v: unknown, min: number, max: number, nullable = false): string | null {
  if (v == null && nullable) return null;
  if (typeof v !== "string" || !v.isWellFormed() || v.includes("\0"))
    throw lateError("INVALID_REQUEST");
  const clean = v.trim();
  if (nullable && !clean) return null;
  if (Array.from(clean).length < min || Array.from(clean).length > max)
    throw lateError("INVALID_REQUEST");
  return clean;
}
export function validateLatePreview(value: unknown) {
  const r = record(value, ["qr_payload"]);
  return text(r.qr_payload, 1, 4096)!;
}
export function validateLatePickup(value: unknown): LatePickupPayload {
  const r = record(
    value,
    ["reason", "confirmed", "qr_payload", "received_by"],
    ["representative_name", "note"]
  );
  if (r.confirmed !== true || !["KOMTING", "REPRESENTATIVE"].includes(r.received_by as string))
    throw lateError("INVALID_REQUEST");
  const rep = text(r.representative_name, 1, 255, true);
  if ((r.received_by === "REPRESENTATIVE" && !rep) || (r.received_by === "KOMTING" && rep))
    throw lateError("INVALID_REQUEST");
  return {
    reason: text(r.reason, 10, 1000)!,
    confirmed: true,
    qr_payload: text(r.qr_payload, 1, 4096)!,
    received_by: r.received_by as "KOMTING" | "REPRESENTATIVE",
    representative_name: rep,
    note: text(r.note, 0, 2000, true),
  };
}
export function createLatePickupRepository(db = createSupabaseAdminClient()): LatePickupRepository {
  return {
    async preview(id, actor, hash) {
      const { data, error } = await db
        .rpc("rpc_admin_late_pickup_preview", { p_booking_id: id, p_actor: actor, p_qr_hash: hash })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) mapLateDatabaseError(error);
      if (!data) throw lateError("TRANSACTION_CONFLICT");
      return data as unknown as LatePickupPreview;
    },
    async confirm(id, actor, payload, hash, key, requestId) {
      const { data, error } = await db
        .rpc("rpc_admin_late_pickup", {
          p_booking_id: id,
          p_actor: actor,
          p_qr_hash: hash,
          p_reason: payload.reason,
          p_confirmed: payload.confirmed,
          p_received_by: payload.received_by,
          p_representative_name: payload.representative_name ?? null,
          p_note: payload.note ?? null,
          p_key: key,
          p_request_id: requestId,
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) mapLateDatabaseError(error);
      if (!data)
        throw new AuthError({
          status: 503,
          code: "TRANSACTION_SERVICE_UNAVAILABLE",
          message: "Hasil RPC tidak tersedia; diagnosis sebelum retry key yang sama.",
        });
      return data as unknown as LatePickupResult;
    },
  };
}
export async function previewLatePickup(
  ctx: AuthenticatedUserContext,
  id: string,
  body: unknown,
  repo?: LatePickupRepository
) {
  requireCorrectionAdmin(ctx);
  const bookingId = parseUuidParam(id, "booking_id"),
    qr = validateLatePreview(body);
  return (repo ?? createLatePickupRepository()).preview(bookingId, ctx.user.id, hashQrPayload(qr));
}
export async function confirmLatePickup(
  ctx: AuthenticatedUserContext,
  id: string,
  body: unknown,
  key: string | null,
  requestId: string,
  repo?: LatePickupRepository
) {
  requireCorrectionAdmin(ctx);
  const bookingId = parseUuidParam(id, "booking_id"),
    payload = validateLatePickup(body),
    cleanKey = validateCorrectionKey(key);
  const { qr_payload, ...safe } = payload;
  return (repo ?? createLatePickupRepository()).confirm(
    bookingId,
    ctx.user.id,
    safe,
    hashQrPayload(qr_payload),
    cleanKey,
    requestId
  );
}
