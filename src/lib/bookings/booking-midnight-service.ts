import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateBookingBatch, expiryError } from "./booking-expiry-service";
export interface BookingMidnightResult {
  cancelled: number;
  checked_available: number;
  needs_admin: number;
  batch_size: number;
  has_more: boolean;
  server_time: string;
  job_audit_log_id: string;
}
export interface BookingMidnightRepository {
  check(batchSize: number, requestId: string): Promise<BookingMidnightResult>;
}
export function createBookingMidnightRepository(
  client = createSupabaseAdminClient()
): BookingMidnightRepository {
  return {
    async check(batchSize, requestId) {
      const { data, error } = await client
        .rpc("rpc_check_midnight_bookings", { p_batch_size: batchSize, p_request_id: requestId })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) {
        if (["PGRST202", "42883"].includes(error.code ?? ""))
          throw expiryError(503, "TRANSACTION_SERVICE_UNAVAILABLE", "RPC midnight belum tersedia.");
        if (
          ["40P01", "40001", "55P03", "57014"].includes(error.code ?? "") ||
          error.message?.includes("PINJAM_EXPIRY:TRANSACTION_CONFLICT")
        )
          throw expiryError(
            409,
            "TRANSACTION_CONFLICT",
            "Pemeriksaan midnight tidak dapat diselesaikan."
          );
        throw expiryError(
          500,
          "DATABASE_ERROR",
          "Pemeriksaan midnight gagal; periksa hasil sebelum retry."
        );
      }
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw expiryError(
          503,
          "TRANSACTION_SERVICE_UNAVAILABLE",
          "Hasil midnight tidak dapat dipastikan."
        );
      const result = data as unknown as BookingMidnightResult;
      if (
        [result.cancelled, result.checked_available, result.needs_admin].some(
          (n) => !Number.isInteger(n) || n < 0
        ) ||
        result.cancelled + result.checked_available + result.needs_admin > batchSize ||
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
          "Hasil midnight tidak dapat dipastikan."
        );
      return result;
    },
  };
}
export async function checkMidnightBookingBatch(
  body: unknown,
  requestId: string,
  repository?: BookingMidnightRepository
): Promise<BookingMidnightResult> {
  const size = validateBookingBatch(body, requestId);
  return (repository ?? createBookingMidnightRepository()).check(size, requestId);
}
