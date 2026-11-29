import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateBookingBatch, expiryError } from "./booking-expiry-service";
export type ReminderKind = "overdue" | "pickup";
export interface ReminderResult {
  queued: number;
  batch_size: number;
  has_more: boolean;
  server_time: string;
  job_audit_log_id: string;
}
export interface ReminderRepository {
  enqueue(kind: ReminderKind, size: number, requestId: string): Promise<ReminderResult>;
}
export function createReminderRepository(client = createSupabaseAdminClient()): ReminderRepository {
  return {
    async enqueue(kind, size, requestId) {
      if (kind !== "overdue" && kind !== "pickup")
        throw expiryError(400, "INVALID_REQUEST", "Jenis reminder tidak valid.");
      const { data, error } = await client
        .rpc(kind === "pickup" ? "rpc_enqueue_pickup_reminders" : "rpc_enqueue_overdue_reminders", {
          p_batch_size: size,
          p_request_id: requestId,
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) {
        if (["PGRST202", "42883"].includes(error.code ?? ""))
          throw expiryError(503, "TRANSACTION_SERVICE_UNAVAILABLE", "RPC reminder belum tersedia.");
        if (
          ["40P01", "40001", "55P03", "57014"].includes(error.code ?? "") ||
          error.message?.startsWith("PINJAM_REMINDER:TRANSACTION_CONFLICT")
        )
          throw expiryError(
            409,
            "TRANSACTION_CONFLICT",
            "Transaksi reminder tidak dapat diselesaikan."
          );
        throw expiryError(
          500,
          "DATABASE_ERROR",
          "Producer reminder gagal; periksa hasil sebelum retry."
        );
      }
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw expiryError(
          503,
          "TRANSACTION_SERVICE_UNAVAILABLE",
          "Hasil reminder tidak dapat dipastikan."
        );
      const r = data as unknown as ReminderResult;
      if (
        !Number.isInteger(r.queued) ||
        r.queued < 0 ||
        r.queued > size ||
        r.batch_size !== size ||
        typeof r.has_more !== "boolean" ||
        typeof r.server_time !== "string" ||
        !Number.isFinite(Date.parse(r.server_time)) ||
        typeof r.job_audit_log_id !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(r.job_audit_log_id)
      )
        throw expiryError(
          503,
          "TRANSACTION_SERVICE_UNAVAILABLE",
          "Hasil reminder tidak dapat dipastikan."
        );
      return r;
    },
  };
}
export async function enqueueReminderBatch(
  kind: ReminderKind,
  body: unknown,
  id: string,
  repository?: ReminderRepository
) {
  const size = validateBookingBatch(body, id);
  return (repository ?? createReminderRepository()).enqueue(kind, size, id);
}
