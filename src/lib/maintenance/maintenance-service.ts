import "server-only";

import type { PaginationMeta } from "@/lib/api/types";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { parseListQuery, parseUuidParam } from "@/lib/http/request";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  validateCompleteMaintenanceForm,
  validateStartMaintenanceForm,
} from "@/lib/validation/staff";
import type { MaintenanceRecord, MaintenanceStatus } from "@/types/domain";

export interface MaintenanceRecordRow {
  id: string;
  projector_id: string;
  reason: string;
  note: string | null;
  status: MaintenanceStatus;
  created_by: string;
  started_at: string;
  resolution_note: string | null;
  completed_by: string | null;
  completed_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface MaintenanceRepository {
  listMaintenance(params: {
    status?: MaintenanceStatus;
    page: number;
    pageSize: number;
  }): Promise<{ items: MaintenanceRecord[]; totalItems: number }>;

  getMaintenanceById(id: string): Promise<MaintenanceRecordRow | null>;

  startMaintenance(params: {
    projectorId: string;
    reason: string;
    note?: string | null;
    staffUserId: string;
    staffRole: "STAFF" | "ADMIN";
    staffGeneration?: number;
    requestId: string;
  }): Promise<MaintenanceRecord>;

  completeMaintenance(params: {
    maintenanceId: string;
    resolutionNote: string;
    setProjectorAvailable: boolean;
    staffUserId: string;
    staffRole: "STAFF" | "ADMIN";
    staffGeneration?: number;
    requestId: string;
  }): Promise<MaintenanceRecord>;
}

export interface MaintenanceServiceDeps {
  repository?: MaintenanceRepository;
}

function parseJsonObject(rawBody: unknown): Record<string, unknown> {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    throw new AuthError({
      status: 400,
      code: "INVALID_REQUEST",
      message: "Body permintaan harus berupa objek JSON yang valid.",
    });
  }
  return rawBody as Record<string, unknown>;
}

export function decodeMaintenanceRpc(
  data: unknown,
  error: { code?: string; message: string } | null
): MaintenanceRecord {
  if (error) {
    if (["55P03", "40P01", "40001"].includes(error.code ?? ""))
      throw new AuthError({
        status: 409,
        code: "TRANSACTION_CONFLICT",
        message: "Resource sedang diproses. Periksa status sebelum mencoba lagi.",
      });
    const statuses: Record<string, number> = {
      FORBIDDEN: 403,
      PROJECTOR_NOT_FOUND: 404,
      MAINTENANCE_NOT_FOUND: 404,
      PROJECTOR_INACTIVE: 400,
      PROJECTOR_BORROWED: 409,
      ACTIVE_LOAN_EXISTS: 409,
      MAINTENANCE_ALREADY_ACTIVE: 409,
      MAINTENANCE_ALREADY_COMPLETED: 409,
      INVALID_REQUEST: 400,
    };
    for (const [code, status] of Object.entries(statuses))
      if (error.message.includes(`PINJAM_MAINTENANCE:${code}`))
        throw new AuthError({ status, code, message: `Operasi maintenance ditolak (${code}).` });
    if (["PGRST202", "42883", "42P01", "42703"].includes(error.code ?? ""))
      throw new AuthError({
        status: 503,
        code: "TRANSACTION_SERVICE_UNAVAILABLE",
        message: "RPC maintenance belum tersedia.",
      });
    if (!error.code || error.code === "57014")
      throw new AuthError({
        status: 503,
        code: "TRANSACTION_OUTCOME_UNKNOWN",
        message:
          "Hasil maintenance belum dapat dipastikan. Periksa daftar maintenance dan status unit; jangan ulang otomatis.",
      });
    throw new AuthError({
      status: 500,
      code: "DATABASE_ERROR",
      message: "Transaksi maintenance gagal dan tidak diselesaikan.",
    });
  }
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("id" in data) ||
    typeof data.id !== "string" ||
    !("projector_id" in data) ||
    typeof data.projector_id !== "string" ||
    !("status" in data) ||
    !["IN_PROGRESS", "COMPLETED"].includes(String(data.status))
  )
    throw new AuthError({
      status: 503,
      code: "TRANSACTION_OUTCOME_UNKNOWN",
      message: "Periksa status maintenance sebelum mencoba kembali.",
    });
  const r = data as MaintenanceRecordRow;
  return {
    id: r.id,
    projector_id: r.projector_id,
    reason: r.reason,
    note: r.note,
    status: r.status,
    started_at: r.started_at,
    resolution_note: r.resolution_note,
    completed_at: r.completed_at,
  };
}

export function createSupabaseMaintenanceRepository(
  adminClient?: ReturnType<typeof createSupabaseAdminClient>
): MaintenanceRepository {
  const admin = adminClient ?? createSupabaseAdminClient();

  return {
    async listMaintenance(params) {
      let query = admin.from("maintenance_records").select("*", { count: "exact" });

      if (params.status) {
        query = query.eq("status", params.status);
      }

      query = query.order("started_at", { ascending: false });

      const page = Math.max(1, params.page);
      const pageSize = Math.min(100, Math.max(1, params.pageSize));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      query = query.range(from, to);

      const { data, count, error } = await query;
      if (error) {
        throw new AuthError({
          status: 500,
          code: "DATABASE_ERROR",
          message: `Gagal memuat catatan maintenance: ${error.message}`,
        });
      }

      const items: MaintenanceRecord[] = (data ?? []).map((row) => ({
        id: row.id,
        projector_id: row.projector_id,
        reason: row.reason,
        note: row.note,
        status: row.status as MaintenanceStatus,
        started_at: row.started_at,
        resolution_note: row.resolution_note,
        completed_at: row.completed_at,
      }));

      return {
        items,
        totalItems: count ?? 0,
      };
    },

    async getMaintenanceById(id: string) {
      const { data, error } = await admin
        .from("maintenance_records")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) {
        throw new AuthError({
          status: 500,
          code: "DATABASE_ERROR",
          message: `Gagal memuat catatan maintenance: ${error.message}`,
        });
      }

      return data as MaintenanceRecordRow | null;
    },

    async startMaintenance(params) {
      const { data, error } = await admin
        .rpc("rpc_staff_start_maintenance", {
          p_projector: params.projectorId,
          p_actor: params.staffUserId,
          p_reason: params.reason,
          p_note: params.note ?? null,
          p_request: params.requestId,
          p_generation: params.staffGeneration ?? 0,
        })
        .abortSignal(AbortSignal.timeout(15000))
        .then(
          (result) => result,
          () => {
            throw new AuthError({
              status: 503,
              code: "TRANSACTION_OUTCOME_UNKNOWN",
              message:
                "Hasil maintenance belum dapat dipastikan. Periksa status sebelum mencoba kembali.",
            });
          }
        );
      return decodeMaintenanceRpc(data, error);
    },
    async completeMaintenance(params) {
      const { data, error } = await admin
        .rpc("rpc_staff_complete_maintenance", {
          p_maintenance: params.maintenanceId,
          p_actor: params.staffUserId,
          p_resolution: params.resolutionNote,
          p_available: params.setProjectorAvailable,
          p_request: params.requestId,
          p_generation: params.staffGeneration ?? 0,
        })
        .abortSignal(AbortSignal.timeout(15000))
        .then(
          (result) => result,
          () => {
            throw new AuthError({
              status: 503,
              code: "TRANSACTION_OUTCOME_UNKNOWN",
              message:
                "Hasil maintenance belum dapat dipastikan. Periksa status sebelum mencoba kembali.",
            });
          }
        );
      return decodeMaintenanceRpc(data, error);
    },
  };
}

export async function listStaffMaintenance(
  context: AuthenticatedUserContext,
  requestUrl: string,
  deps: MaintenanceServiceDeps = {}
): Promise<{ items: MaintenanceRecord[]; pagination: PaginationMeta }> {
  const repository = deps.repository ?? createSupabaseMaintenanceRepository();
  const parsed = parseListQuery(requestUrl, {
    allowedSortBy: ["started_at", "status"],
    defaultSortBy: "started_at",
  });

  const rawStatus = parsed.searchParams.get("status")?.trim() ?? "";
  let status: MaintenanceStatus | undefined;
  if (rawStatus && rawStatus !== "ALL") {
    if (rawStatus !== "IN_PROGRESS" && rawStatus !== "COMPLETED") {
      throw new AuthError({
        status: 400,
        code: "INVALID_REQUEST",
        message: "Filter status maintenance tidak valid (harus IN_PROGRESS atau COMPLETED).",
        details: [{ field: "status", reason: "INVALID_ENUM" }],
      });
    }
    status = rawStatus as MaintenanceStatus;
  }

  const { items, totalItems } = await repository.listMaintenance({
    status,
    page: parsed.page,
    pageSize: parsed.pageSize,
  });

  const totalPages = Math.max(1, Math.ceil(totalItems / parsed.pageSize));

  return {
    items,
    pagination: {
      page: parsed.page,
      page_size: parsed.pageSize,
      total_items: totalItems,
      total_pages: totalPages,
    },
  };
}

export async function startStaffMaintenance(
  context: AuthenticatedUserContext,
  projectorId: string,
  rawBody: unknown,
  requestId: string,
  deps: MaintenanceServiceDeps = {}
): Promise<MaintenanceRecord> {
  const repository = deps.repository ?? createSupabaseMaintenanceRepository();
  const validProjectorId = parseUuidParam(projectorId, "projectorId");
  const body = parseJsonObject(rawBody);

  const reasonRaw = body.reason;
  if (typeof reasonRaw !== "string") {
    throw new AuthError({
      status: 400,
      code: "INVALID_REQUEST",
      message: "Alasan maintenance wajib diisi dalam bentuk teks.",
      details: [{ field: "reason", reason: "REQUIRED_FIELD" }],
    });
  }

  const validation = validateStartMaintenanceForm({ reason: reasonRaw });
  if (validation.reason) {
    throw new AuthError({
      status: 422,
      code: "VALIDATION_ERROR",
      message: validation.reason,
      details: [{ field: "reason", reason: "VALIDATION_FAILED" }],
    });
  }

  let note: string | null = null;
  if ("note" in body) {
    if (body.note !== null && typeof body.note !== "string") {
      throw new AuthError({
        status: 422,
        code: "INVALID_REQUEST",
        message: "Catatan harus berupa teks atau null.",
        details: [{ field: "note", reason: "INVALID_TYPE" }],
      });
    }
    note = body.note ? (body.note as string).trim() || null : null;
  }

  if (!["STAFF", "ADMIN"].includes(context.user.role) || context.user.account_status !== "ACTIVE")
    throw new AuthError({
      status: 403,
      code: "FORBIDDEN",
      message: "STAFF/ADMIN aktif diperlukan.",
    });
  const staffRole = context.user.role === "ADMIN" ? "ADMIN" : "STAFF";

  return repository.startMaintenance({
    projectorId: validProjectorId,
    reason: reasonRaw.trim(),
    note,
    staffUserId: context.user.id,
    staffRole,
    staffGeneration: context.rawUser.staff_access_generation ?? 0,
    requestId,
  });
}

export async function completeStaffMaintenance(
  context: AuthenticatedUserContext,
  maintenanceId: string,
  rawBody: unknown,
  requestId: string,
  deps: MaintenanceServiceDeps = {}
): Promise<MaintenanceRecord> {
  const repository = deps.repository ?? createSupabaseMaintenanceRepository();
  const validMaintenanceId = parseUuidParam(maintenanceId, "maintenanceId");
  const body = parseJsonObject(rawBody);

  const resolutionNoteRaw = body.resolution_note;
  if (typeof resolutionNoteRaw !== "string") {
    throw new AuthError({
      status: 400,
      code: "INVALID_REQUEST",
      message: "Catatan penyelesaian maintenance wajib diisi dalam bentuk teks.",
      details: [{ field: "resolution_note", reason: "REQUIRED_FIELD" }],
    });
  }

  const validation = validateCompleteMaintenanceForm({ resolutionNote: resolutionNoteRaw });
  if (validation.resolutionNote) {
    throw new AuthError({
      status: 422,
      code: "VALIDATION_ERROR",
      message: validation.resolutionNote,
      details: [{ field: "resolution_note", reason: "VALIDATION_FAILED" }],
    });
  }

  let setProjectorAvailable = true;
  if ("set_projector_available" in body) {
    if (typeof body.set_projector_available !== "boolean") {
      throw new AuthError({
        status: 422,
        code: "INVALID_REQUEST",
        message: "set_projector_available harus berupa boolean.",
        details: [{ field: "set_projector_available", reason: "INVALID_TYPE" }],
      });
    }
    setProjectorAvailable = body.set_projector_available;
  }

  if (!["STAFF", "ADMIN"].includes(context.user.role) || context.user.account_status !== "ACTIVE")
    throw new AuthError({
      status: 403,
      code: "FORBIDDEN",
      message: "STAFF/ADMIN aktif diperlukan.",
    });
  const staffRole = context.user.role === "ADMIN" ? "ADMIN" : "STAFF";

  return repository.completeMaintenance({
    maintenanceId: validMaintenanceId,
    resolutionNote: resolutionNoteRaw.trim(),
    setProjectorAvailable,
    staffUserId: context.user.id,
    staffRole,
    staffGeneration: context.rawUser.staff_access_generation ?? 0,
    requestId,
  });
}
