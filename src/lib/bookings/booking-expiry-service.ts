import "server-only";
import { AuthError } from "@/lib/auth/errors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface BookingExpiryResult {
  expired: number;
  batch_size: number;
  has_more: boolean;
  server_time: string;
  job_audit_log_id: string;
}
export interface BookingExpiryRepository {
  expire(batchSize: number, requestId: string): Promise<BookingExpiryResult>;
}
export function expiryError(status: number, code: string, message: string) {
  return new AuthError({ status, code, message });
}
export function createBookingExpiryRepository(
  client = createSupabaseAdminClient()
): BookingExpiryRepository {
  return {
    async expire(batchSize, requestId) {
      const { data, error } = await client
        .rpc("rpc_expire_bookings", {
          p_batch_size: batchSize,
          p_request_id: requestId,
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) {
        if (["PGRST202", "42883"].includes(error.code ?? ""))
          throw expiryError(503, "TRANSACTION_SERVICE_UNAVAILABLE", "RPC expiry belum tersedia.");
        if (
          ["40P01", "40001", "55P03", "57014"].includes(error.code ?? "") ||
          error.message?.includes("PINJAM_EXPIRY:TRANSACTION_CONFLICT")
        )
          throw expiryError(
            409,
            "TRANSACTION_CONFLICT",
            "Worker tidak dapat menyelesaikan transaksi."
          );
        throw expiryError(
          500,
          "DATABASE_ERROR",
          "Worker expiry gagal; periksa hasil secara aman sebelum retry."
        );
      }
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw expiryError(
          503,
          "TRANSACTION_SERVICE_UNAVAILABLE",
          "Hasil worker tidak dapat dipastikan."
        );
      const result = data as unknown as BookingExpiryResult;
      if (
        !Number.isInteger(result.expired) ||
        result.expired < 0 ||
        result.expired > batchSize ||
        result.batch_size !== batchSize ||
        typeof result.has_more !== "boolean" ||
        typeof result.server_time !== "string" ||
        !Number.isFinite(Date.parse(result.server_time)) ||
        typeof result.job_audit_log_id !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(result.job_audit_log_id)
      )
        throw expiryError(
          503,
          "TRANSACTION_SERVICE_UNAVAILABLE",
          "Hasil worker tidak dapat dipastikan."
        );
      return result;
    },
  };
}
export function validateBookingBatch(body: unknown, requestId: string): number {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => k !== "batch_size")
  )
    throw expiryError(400, "INVALID_REQUEST", "Gunakan object dengan batch_size opsional.");
  const size = Object.hasOwn(body, "batch_size")
    ? (body as Record<string, unknown>).batch_size
    : 100;
  if (
    !Number.isInteger(size) ||
    (size as number) < 1 ||
    (size as number) > 500 ||
    !requestId.trim() ||
    requestId.length > 200
  )
    throw expiryError(400, "INVALID_REQUEST", "batch_size harus integer1–500.");
  return size as number;
}
export async function expireBookingBatch(
  body: unknown,
  requestId: string,
  repository?: BookingExpiryRepository
): Promise<BookingExpiryResult> {
  const size = validateBookingBatch(body, requestId);
  return (repository ?? createBookingExpiryRepository()).expire(size, requestId);
}
