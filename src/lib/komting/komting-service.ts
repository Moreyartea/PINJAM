import "server-only";

import type { PaginationMeta } from "@/lib/api/types";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { parseListQuery, parseUuidParam } from "@/lib/http/request";
import {
  createSupabaseIdentityStorageAdapter,
  type IdentityStorageAdapter,
} from "@/lib/storage/identity-storage";
import { mapManagementError } from "@/lib/admin/management-http";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { KomtingApplicationRow } from "@/lib/supabase/database.types";
import type {
  AdminAssignmentActiveBookingSummary,
  AdminAssignmentActiveLoanSummary,
  AdminAssignmentClassHistoryItem,
  AdminKomtingAssignmentDetail,
  AdminKomtingAssignmentListItem,
  ApplicationStatus,
  AssignmentStatus,
  KomtingApplication,
} from "@/types/domain";

const VALID_ASSIGNMENT_STATUSES = new Set<AssignmentStatus>([
  "ACTIVE",
  "INACTIVE",
  "REPLACED",
]);

const VALID_APPLICATION_STATUSES = new Set<ApplicationStatus>([
  "PENDING_EMAIL_VERIFICATION",
  "PENDING_VERIFICATION",
  "PENDING_REVIEW",
  "PENDING_REPLACEMENT_NOTICE",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
]);

const ACTIVE_APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  "PENDING_EMAIL_VERIFICATION",
  "PENDING_VERIFICATION",
  "PENDING_REVIEW",
  "PENDING_REPLACEMENT_NOTICE",
];

export interface AdminApplicationDetail extends KomtingApplication {
  has_identity_photo: boolean;
  identity_photo_signed_url: string | null;
}

export interface ApprovalResult {
  application_id: string;
  status: string;
  assignment: {
    id: string;
    status: string;
    class_name: string;
  };
}

export interface KomtingApplicationListItem extends KomtingApplication {
  has_identity_photo: boolean;
}

export interface KomtingWorkflowRepository {
  isActiveClass?(name:string):Promise<boolean>;
  hasActiveAssignmentForUser(userId: string): Promise<boolean>;
  hasActiveAssignmentForClass(className: string): Promise<boolean>;
  hasActiveApplicationForUser(userId: string): Promise<boolean>;
  createApplication(params: {
    userId: string;
    recipientEmail: string;
    studentId: string;
    className: string;
    identityPhotoStorageKey: string;
    applicationType: "NEW" | "REPLACEMENT";
    requestId: string;
  }): Promise<KomtingApplicationRow>;
  getLatestApplicationForUser(userId: string): Promise<{
    application: KomtingApplicationRow;
    fullName: string;
    email: string;
  } | null>;
  listApplications(params: {
    status?: ApplicationStatus;
    page: number;
    pageSize: number;
    sortBy: string;
    sortOrder: "asc" | "desc";
  }): Promise<{
    items: Array<{ application: KomtingApplicationRow; fullName: string; email: string }>;
    totalItems: number;
  }>;
  getApplicationById(applicationId: string): Promise<{
    application: KomtingApplicationRow;
    fullName: string;
    email: string;
  } | null>;
  approveApplicationAtomic(params: {
    applicationId: string;
    adminUserId: string;
    adminNote: string | null;
    requestId: string;
  }): Promise<ApprovalResult>;
  rejectApplicationAtomic(params: {
    applicationId: string;
    adminUserId: string;
    reason: string;
    requestId: string;
  }): Promise<KomtingApplication>;
  approveReplacementAtomic(params: {
    applicationId: string;
    adminUserId: string;
    adminNote: string | null;
    requestId: string;
  }): Promise<ApprovalResult>;
  deactivateAssignmentAtomic(params: {
    assignmentId: string;
    adminUserId: string;
    reason: string;
    requestId: string;
  }): Promise<{ success: boolean }>;
  listAssignments(params: {
    status?: AssignmentStatus;
    className?: string;
    search?: string;
    page: number;
    pageSize: number;
    sortBy: string;
    sortOrder: "asc" | "desc";
  }): Promise<{
    items: AdminKomtingAssignmentListItem[];
    totalItems: number;
  }>;
  getAssignmentDetailById(assignmentId: string): Promise<AdminKomtingAssignmentDetail | null>;
}

export interface KomtingServiceDeps {
  repository?: KomtingWorkflowRepository;
  storage?: IdentityStorageAdapter;
}

function mapApplicationRow(
  row: KomtingApplicationRow,
  userMeta?: { fullName?: string; email?: string }
): KomtingApplication {
  return {
    application_id: row.id,
    ...(userMeta?.fullName ? { full_name: userMeta.fullName } : {}),
    ...(userMeta?.email ? { email: userMeta.email } : {}),
    student_id: row.student_id,
    class_name: row.class_name,
    application_type: row.application_type,
    status: row.status,
    submitted_at: row.submitted_at,
    admin_note: row.admin_note,
    rejection_reason: row.rejection_reason,
  };
}

function mapDatabaseErrorToAuthError(error: { code?: string; message: string }): AuthError {
  if(error.message.includes('PINJAM_ERR:CLASS_NOT_ACTIVE')) return new AuthError({status:422,code:'CLASS_NOT_ACTIVE',message:'Kelas tidak tersedia atau sedang nonaktif.'});
  const msg = error.message;
  if (msg.includes("PINJAM_ERR:EMAIL_NOT_VERIFIED")) return new AuthError({status:403,code:"EMAIL_NOT_VERIFIED",message:"Email harus diverifikasi sebelum pengajuan."});

  if (msg.includes("PINJAM_ERR:APPLICATION_NOT_FOUND")) {
    return new AuthError({
      status: 404,
      code: "NOT_FOUND",
      message: "Pengajuan komting tidak ditemukan.",
    });
  }
  if (msg.includes("PINJAM_ERR:ASSIGNMENT_NOT_FOUND")) {
    return new AuthError({
      status: 404,
      code: "NOT_FOUND",
      message: "Penugasan komting tidak ditemukan.",
    });
  }
  if (
    msg.includes("PINJAM_ERR:APPLICATION_ALREADY_EXISTS") ||
    msg.includes("uq_komting_applications_active_per_user")
  ) {
    return new AuthError({
      status: 409,
      code: "APPLICATION_ALREADY_EXISTS",
      message: "Pengajuan komting aktif sudah terdaftar.",
    });
  }
  if (
    msg.includes("PINJAM_ERR:CLASS_ALREADY_HAS_ACTIVE_KOMTING") ||
    msg.includes("uq_komting_assignments_active_class")
  ) {
    return new AuthError({
      status: 409,
      code: "CLASS_ALREADY_HAS_ACTIVE_KOMTING",
      message: "Kelas ini sudah memiliki komting aktif.",
    });
  }
  if (
    msg.includes("PINJAM_ERR:STUDENT_ALREADY_HAS_ACTIVE_ASSIGNMENT") ||
    msg.includes("uq_komting_assignments_active_user")
  ) {
    return new AuthError({
      status: 409,
      code: "STUDENT_ALREADY_HAS_ACTIVE_ASSIGNMENT",
      message: "Mahasiswa sudah memiliki penugasan komting aktif.",
    });
  }
  if (msg.includes("PINJAM_ERR:APPLICATION_STATUS_INVALID")) {
    return new AuthError({
      status: 409,
      code: "APPLICATION_STATUS_INVALID",
      message: "Status pengajuan saat ini tidak mengizinkan aksi tersebut.",
    });
  }
  if (msg.includes("PINJAM_ERR:ASSIGNMENT_NOT_ACTIVE")) {
    return new AuthError({
      status: 409,
      code: "ASSIGNMENT_NOT_ACTIVE",
      message: "Penugasan komting sudah tidak aktif.",
    });
  }
  if (msg.includes("PINJAM_ERR:ACCOUNT_NOT_ACTIVE")) {
    return new AuthError({
      status: 403,
      code: "ACCOUNT_NOT_ACTIVE",
      message: "Akun pemohon tidak memenuhi syarat status aktif.",
    });
  }
  if (msg.includes("PINJAM_ERR:FORBIDDEN")) {
    return new AuthError({
      status: 403,
      code: "FORBIDDEN",
      message: "Pemohon tidak memiliki role KOMTING.",
    });
  }
  if (msg.includes("PINJAM_ERR:INVALID_REASON")) {
    return new AuthError({
      status: 422,
      code: "INVALID_REQUEST",
      message: "Alasan wajib diisi.",
      details: [{ field: "reason", reason: "REQUIRED" }],
    });
  }

  return new AuthError({
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Terjadi kesalahan internal saat memproses alur komting.",
  });
}

export function createSupabaseKomtingWorkflowRepository(admin = createSupabaseAdminClient(), applicationRpc: "rpc_komting_submit_application" | "rpc_komting_registration_application" = "rpc_komting_submit_application"): KomtingWorkflowRepository {

  return {
    async isActiveClass(name){
      const literal=name.trim().replace(/[\\%_]/g,"\\$&");
      const {data,error}=await admin.from("classes").select("id,status").ilike("name",literal).maybeSingle();
      if(error)throw new AuthError({status:503,code:"TRANSACTION_SERVICE_UNAVAILABLE",message:"Katalog kelas belum tersedia."});
      return data?.status==="ACTIVE";
    },
    async hasActiveAssignmentForUser(userId) {
      const { data, error } = await admin
        .from("komting_assignments")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "ACTIVE")
        .maybeSingle();

      if (error) throw mapDatabaseErrorToAuthError(error);
      return Boolean(data);
    },

    async hasActiveAssignmentForClass(className) {
      const { data, error } = await admin
        .from("komting_assignments")
        .select("id")
        .ilike("class_name", className.trim())
        .eq("status", "ACTIVE")
        .maybeSingle();

      if (error) throw mapDatabaseErrorToAuthError(error);
      return Boolean(data);
    },

    async hasActiveApplicationForUser(userId) {
      const { data, error } = await admin
        .from("komting_applications")
        .select("id")
        .eq("user_id", userId)
        .in("status", [...ACTIVE_APPLICATION_STATUSES])
        .maybeSingle();

      if (error) throw mapDatabaseErrorToAuthError(error);
      return Boolean(data);
    },

    async createApplication({userId,studentId,className,identityPhotoStorageKey,requestId}) {
      const {data,error}=await admin.rpc(applicationRpc,{p_user:userId,p_student:studentId,p_class:className,p_photo:identityPhotoStorageKey,p_request:requestId}).abortSignal(AbortSignal.timeout(15000)).then(result=>result,()=>{throw new AuthError({status:503,code:"TRANSACTION_OUTCOME_UNKNOWN",message:"Periksa status pengajuan sebelum mencoba kembali."});});
      if(error){
        if(!error.code)throw new AuthError({status:503,code:"TRANSACTION_OUTCOME_UNKNOWN",message:"Hasil pengajuan belum dapat dipastikan. Periksa status pengajuan sebelum mencoba kembali."});
        if(["PGRST202","42883","42P01","42703","55P03","57014","40P01","40001"].includes(error.code)||error.message.includes("PINJAM_MANAGEMENT:"))mapManagementError(error);
        throw mapDatabaseErrorToAuthError(error);
      }
      if(!data||typeof data!=="object"||Array.isArray(data)||typeof data.id!=="string")throw new AuthError({status:503,code:"TRANSACTION_OUTCOME_UNKNOWN",message:"Periksa status pengajuan sebelum mencoba kembali."});
      return data as unknown as KomtingApplicationRow;
    },

    async getLatestApplicationForUser(userId) {
      const { data: app, error } = await admin
        .from("komting_applications")
        .select("*")
        .eq("user_id", userId)
        .order("submitted_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw mapDatabaseErrorToAuthError(error);
      if (!app) return null;

      const { data: userRow } = await admin
        .from("users")
        .select("full_name, email")
        .eq("id", userId)
        .maybeSingle();

      return {
        application: app,
        fullName: userRow?.full_name ?? "",
        email: userRow?.email ?? "",
      };
    },

    async listApplications({ status, page, pageSize, sortBy, sortOrder }) {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let query = admin
        .from("komting_applications")
        .select("*", { count: "exact" })
        .order(sortBy, { ascending: sortOrder === "asc" })
        .range(from, to);

      if (status) {
        query = query.eq("status", status);
      }

      const { data, count, error } = await query;
      if (error) throw mapDatabaseErrorToAuthError(error);

      const rows = data ?? [];
      const userIds = Array.from(new Set(rows.map((r) => r.user_id)));
      const usersMap = new Map<string, { fullName: string; email: string }>();

      if (userIds.length > 0) {
        const { data: userRows } = await admin
          .from("users")
          .select("id, full_name, email")
          .in("id", userIds);

        for (const u of userRows ?? []) {
          usersMap.set(u.id, { fullName: u.full_name, email: u.email });
        }
      }

      return {
        items: rows.map((row) => ({
          application: row,
          fullName: usersMap.get(row.user_id)?.fullName ?? "",
          email: usersMap.get(row.user_id)?.email ?? "",
        })),
        totalItems: count ?? rows.length,
      };
    },

    async getApplicationById(applicationId) {
      const { data: app, error } = await admin
        .from("komting_applications")
        .select("*")
        .eq("id", applicationId)
        .maybeSingle();

      if (error) throw mapDatabaseErrorToAuthError(error);
      if (!app) return null;

      const { data: userRow } = await admin
        .from("users")
        .select("full_name, email")
        .eq("id", app.user_id)
        .maybeSingle();

      return {
        application: app,
        fullName: userRow?.full_name ?? "",
        email: userRow?.email ?? "",
      };
    },

    async approveApplicationAtomic({ applicationId, adminUserId, adminNote, requestId }) {
      const { data, error } = await admin.rpc("rpc_admin_approve_komting_application", {
        p_application_id: applicationId,
        p_admin_user_id: adminUserId,
        p_admin_note: adminNote,
        p_request_id: requestId,
      });

      if (error) throw mapDatabaseErrorToAuthError(error);
      return data as unknown as ApprovalResult;
    },

    async rejectApplicationAtomic({ applicationId, adminUserId, reason, requestId }) {
      const { data, error } = await admin.rpc("rpc_admin_reject_komting_application", {
        p_application_id: applicationId,
        p_admin_user_id: adminUserId,
        p_reason: reason,
        p_request_id: requestId,
      });

      if (error) throw mapDatabaseErrorToAuthError(error);
      return data as unknown as KomtingApplication;
    },

    async approveReplacementAtomic({ applicationId, adminUserId, adminNote, requestId }) {
      const { data, error } = await admin.rpc("rpc_admin_approve_komting_replacement", {
        p_application_id: applicationId,
        p_admin_user_id: adminUserId,
        p_admin_note: adminNote,
        p_request_id: requestId,
      });

      if (error) throw mapDatabaseErrorToAuthError(error);
      return data as unknown as ApprovalResult;
    },

    async deactivateAssignmentAtomic({ assignmentId, adminUserId, reason, requestId }) {
      const { data, error } = await admin.rpc("rpc_admin_deactivate_komting_assignment", {
        p_assignment_id: assignmentId,
        p_admin_user_id: adminUserId,
        p_reason: reason,
        p_request_id: requestId,
      });

      if (error) throw mapDatabaseErrorToAuthError(error);
      const parsed = data as { success?: boolean } | null;
      return { success: Boolean(parsed?.success ?? true) };
    },

    async listAssignments({ status, className, search, page, pageSize, sortBy, sortOrder }) {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      let matchingUserIds: string[] | null = null;
      if (search) {
        const { data: matchedUsers } = await admin
          .from("users")
          .select("id")
          .or(`full_name.ilike.%${search}%,email.ilike.%${search}%`);
        matchingUserIds = (matchedUsers ?? []).map((u) => u.id);
      }

      let query = admin
        .from("komting_assignments")
        .select("*", { count: "exact" });

      if (status) {
        query = query.eq("status", status);
      }

      if (className) {
        query = query.ilike("class_name", `%${className}%`);
      }

      if (search) {
        if (matchingUserIds && matchingUserIds.length > 0) {
          query = query.or(
            `class_name.ilike.%${search}%,user_id.in.(${matchingUserIds.join(",")})`
          );
        } else {
          query = query.ilike("class_name", `%${search}%`);
        }
      }

      const validSortBy = ["started_at", "created_at", "class_name", "status"].includes(sortBy)
        ? sortBy
        : "started_at";

      query = query
        .order(validSortBy, { ascending: sortOrder === "asc" })
        .range(from, to);

      const { data, count, error } = await query;
      if (error) throw mapDatabaseErrorToAuthError(error);

      const rows = data ?? [];
      const totalItems = count ?? 0;
      if (rows.length === 0) {
        return { items: [], totalItems };
      }

      const userIds = Array.from(new Set(rows.map((r) => r.user_id)));

      const usersMap = new Map<string, { fullName: string; email: string }>();
      const { data: userRows } = await admin
        .from("users")
        .select("id, full_name, email")
        .in("id", userIds);
      for (const u of userRows ?? []) {
        usersMap.set(u.id, { fullName: u.full_name, email: u.email });
      }

      const studentIdMap = new Map<string, string | null>();
      const { data: appRows } = await admin
        .from("komting_applications")
        .select("user_id, student_id, submitted_at")
        .in("user_id", userIds)
        .eq("status", "APPROVED")
        .order("submitted_at", { ascending: false });
      for (const app of appRows ?? []) {
        if (!studentIdMap.has(app.user_id) && app.student_id) {
          studentIdMap.set(app.user_id, app.student_id);
        }
      }

      const activeLoansCountMap = new Map<string, number>();
      const { data: loanRows } = await admin
        .from("loans")
        .select("id, komting_id")
        .in("komting_id", userIds)
        .eq("status", "ACTIVE");
      for (const l of loanRows ?? []) {
        activeLoansCountMap.set(l.komting_id, (activeLoansCountMap.get(l.komting_id) ?? 0) + 1);
      }

      const activeBookingsCountMap = new Map<string, number>();
      const { data: bookingRows } = await admin
        .from("bookings")
        .select("id, komting_id")
        .in("komting_id", userIds)
        .eq("status", "CONFIRMED");
      for (const b of bookingRows ?? []) {
        activeBookingsCountMap.set(b.komting_id, (activeBookingsCountMap.get(b.komting_id) ?? 0) + 1);
      }

      const items: AdminKomtingAssignmentListItem[] = rows.map((r) => {
        const user = usersMap.get(r.user_id);
        return {
          id: r.id,
          user_id: r.user_id,
          user_name: user?.fullName ?? "",
          user_email: user?.email ?? "",
          student_id: studentIdMap.get(r.user_id) ?? null,
          class_name: r.class_name,
          status: r.status as AssignmentStatus,
          started_at: r.started_at,
          ended_at: r.ended_at,
          end_reason: r.end_reason,
          active_loans_count: activeLoansCountMap.get(r.user_id) ?? 0,
          active_bookings_count: activeBookingsCountMap.get(r.user_id) ?? 0,
          created_at: r.created_at,
        };
      });

      return { items, totalItems };
    },

    async getAssignmentDetailById(assignmentId) {
      const { data: assign, error } = await admin
        .from("komting_assignments")
        .select("*")
        .eq("id", assignmentId)
        .maybeSingle();

      if (error) throw mapDatabaseErrorToAuthError(error);
      if (!assign) return null;

      const { data: userRow } = await admin
        .from("users")
        .select("id, full_name, email, role, account_status")
        .eq("id", assign.user_id)
        .maybeSingle();

      const { data: appRow } = await admin
        .from("komting_applications")
        .select("student_id")
        .eq("user_id", assign.user_id)
        .eq("status", "APPROVED")
        .order("submitted_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const adminIds = [assign.created_by, assign.ended_by].filter(Boolean) as string[];
      const adminMap = new Map<string, { id: string; full_name: string }>();
      if (adminIds.length > 0) {
        const { data: adminRows } = await admin
          .from("users")
          .select("id, full_name")
          .in("id", adminIds);
        for (const a of adminRows ?? []) {
          adminMap.set(a.id, { id: a.id, full_name: a.full_name });
        }
      }

      type LoanRowWithProjector = {
        id: string;
        picked_up_at: string;
        status: string;
        projectors: { id: string; asset_code: string; name: string } | null;
      };

      const { data: loanRows } = await admin
        .from("loans")
        .select("id, picked_up_at, status, projectors(id, asset_code, name)")
        .eq("komting_id", assign.user_id)
        .eq("status", "ACTIVE");

      const activeLoans: AdminAssignmentActiveLoanSummary[] = (
        (loanRows as unknown as LoanRowWithProjector[]) ?? []
      ).map((l) => ({
        id: l.id,
        asset_code: l.projectors?.asset_code ?? "-",
        projector_name: l.projectors?.name ?? "-",
        borrowed_at: l.picked_up_at,
        due_at: l.picked_up_at,
        status: l.status,
      }));

      const { data: bookingRows } = await admin
        .from("bookings")
        .select("id, booking_date, start_time, status")
        .eq("komting_id", assign.user_id)
        .eq("status", "CONFIRMED")
        .order("booking_date", { ascending: true });

      const activeBookings: AdminAssignmentActiveBookingSummary[] = (bookingRows ?? []).map((b) => ({
        id: b.id,
        booking_date: b.booking_date,
        start_time: b.start_time,
        status: b.status,
      }));

      const { data: historyRows } = await admin
        .from("komting_assignments")
        .select("id, user_id, status, started_at, ended_at, end_reason")
        .ilike("class_name", assign.class_name.trim())
        .order("started_at", { ascending: false });

      const historyUserIds = Array.from(new Set((historyRows ?? []).map((h) => h.user_id)));
      const historyUserMap = new Map<string, string>();
      if (historyUserIds.length > 0) {
        const { data: historyUsers } = await admin
          .from("users")
          .select("id, full_name")
          .in("id", historyUserIds);
        for (const hu of historyUsers ?? []) {
          historyUserMap.set(hu.id, hu.full_name);
        }
      }

      const classHistory: AdminAssignmentClassHistoryItem[] = (historyRows ?? []).map((h) => ({
        id: h.id,
        user_id: h.user_id,
        user_name: historyUserMap.get(h.user_id) ?? "",
        status: h.status as AssignmentStatus,
        started_at: h.started_at,
        ended_at: h.ended_at,
        end_reason: h.end_reason,
      }));

      return {
        id: assign.id,
        class_name: assign.class_name,
        status: assign.status as AssignmentStatus,
        started_at: assign.started_at,
        ended_at: assign.ended_at,
        end_reason: assign.end_reason,
        user: {
          id: userRow?.id ?? assign.user_id,
          full_name: userRow?.full_name ?? "",
          email: userRow?.email ?? "",
          student_id: appRow?.student_id ?? null,
          role: userRow?.role ?? "KOMTING",
          account_status: userRow?.account_status ?? "ACTIVE",
        },
        created_by: assign.created_by ? adminMap.get(assign.created_by) ?? null : null,
        ended_by: assign.ended_by ? adminMap.get(assign.ended_by) ?? null : null,
        active_loans: activeLoans,
        active_bookings: activeBookings,
        class_history: classHistory,
        created_at: assign.created_at,
        updated_at: assign.updated_at,
      };
    },
  };
}

function getFormString(formData: FormData, field: string): string {
  const value = formData.get(field);
  return typeof value === "string" ? value.trim() : "";
}

export async function submitKomtingApplication(
  context: AuthenticatedUserContext,
  formData: FormData,
  requestId: string,
  deps: KomtingServiceDeps = {}
): Promise<{
  application_id: string;
  status: string;
  submitted_at: string;
}> {
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();
  const storage = deps.storage ?? createSupabaseIdentityStorageAdapter();

  const fullName = getFormString(formData, "full_name");
  const email = getFormString(formData, "email").toLowerCase();
  const studentId = getFormString(formData, "student_id");
  const className = getFormString(formData, "class_name");
  const identityPhoto = formData.get("identity_photo");

  const missingDetails: Array<{ field: string; reason: string }> = [];
  if (!fullName) missingDetails.push({ field: "full_name", reason: "REQUIRED" });
  if (!email) missingDetails.push({ field: "email", reason: "REQUIRED" });
  if (!studentId) missingDetails.push({ field: "student_id", reason: "REQUIRED" });
  if (!className) missingDetails.push({ field: "class_name", reason: "REQUIRED" });
  if (!(identityPhoto instanceof File)) {
    missingDetails.push({ field: "identity_photo", reason: "REQUIRED" });
  }

  if (missingDetails.length > 0) {
    throw new AuthError({
      status: 422,
      code: "INVALID_REQUEST",
      message: "Data pengajuan komting belum lengkap.",
      details: missingDetails,
    });
  }

  if (email !== context.user.email.trim().toLowerCase()) {
    throw new AuthError({
      status: 422,
      code: "INVALID_REQUEST",
      message: "Email pengajuan harus sesuai dengan email akun yang sedang login.",
      details: [{ field: "email", reason: "EMAIL_MISMATCH" }],
    });
  }

  if (await repository.hasActiveAssignmentForUser(context.user.id)) {
    throw new AuthError({
      status: 409,
      code: "STUDENT_ALREADY_HAS_ACTIVE_ASSIGNMENT",
      message: "Mahasiswa sudah memiliki penugasan komting aktif.",
    });
  }

  if (await repository.hasActiveApplicationForUser(context.user.id)) {
    throw new AuthError({
      status: 409,
      code: "APPLICATION_ALREADY_EXISTS",
      message: "Pengajuan komting aktif sudah terdaftar.",
    });
  }

  if(repository.isActiveClass && !await repository.isActiveClass(className)) throw new AuthError({status:422,code:"CLASS_NOT_ACTIVE",message:"Kelas tidak tersedia atau sedang nonaktif."});
  const classAlreadyHasKomting = await repository.hasActiveAssignmentForClass(className);
  const applicationType = classAlreadyHasKomting ? "REPLACEMENT" : "NEW";

  const uploaded = await storage.uploadIdentityPhoto({
    userId: context.user.id,
    file: identityPhoto as File,
  });

  try {
    const created = await repository.createApplication({
      userId: context.user.id,
      recipientEmail: context.user.email,
      studentId,
      className,
      identityPhotoStorageKey: uploaded.storageKey,
      applicationType,
      requestId,
    });

    return {
      application_id: created.id,
      status: created.status,
      submitted_at: created.submitted_at,
    };
  } catch (error) {
    if (!(error instanceof AuthError && error.code === "TRANSACTION_OUTCOME_UNKNOWN"))
      await storage.deleteIdentityPhoto(uploaded.storageKey).catch(() => null);
    throw error;
  }
}

export async function getMyKomtingApplication(
  context: AuthenticatedUserContext,
  deps: KomtingServiceDeps = {}
): Promise<KomtingApplication> {
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();
  const result = await repository.getLatestApplicationForUser(context.user.id);

  if (!result) {
    throw new AuthError({
      status: 404,
      code: "NOT_FOUND",
      message: "Belum ada pengajuan komting untuk akun ini.",
    });
  }

  return mapApplicationRow(result.application, {
    fullName: result.fullName,
    email: result.email,
  });
}

export async function listAdminKomtingApplications(
  requestUrl: string,
  deps: KomtingServiceDeps = {}
): Promise<{ items: KomtingApplicationListItem[]; pagination: PaginationMeta }> {
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();
  const parsed = parseListQuery(requestUrl, {
    allowedSortBy: ["submitted_at", "created_at", "status", "class_name"],
    defaultSortBy: "submitted_at",
  });

  const rawStatus = parsed.searchParams.get("status")?.trim() ?? "";
  let statusFilter: ApplicationStatus | undefined;

  if (rawStatus) {
    if (!VALID_APPLICATION_STATUSES.has(rawStatus as ApplicationStatus)) {
      throw new AuthError({
        status: 400,
        code: "INVALID_REQUEST",
        message: "Filter status pengajuan tidak valid.",
        details: [{ field: "status", reason: "INVALID_ENUM" }],
      });
    }
    statusFilter = rawStatus as ApplicationStatus;
  }

  const { items, totalItems } = await repository.listApplications({
    status: statusFilter,
    page: parsed.page,
    pageSize: parsed.pageSize,
    sortBy: parsed.sortBy,
    sortOrder: parsed.sortOrder,
  });

  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / parsed.pageSize);

  return {
    items: items.map(({ application, fullName, email }) => ({
      ...mapApplicationRow(application, { fullName, email }),
      has_identity_photo: Boolean(application.identity_photo_storage_key),
    })),
    pagination: {
      page: parsed.page,
      page_size: parsed.pageSize,
      total_items: totalItems,
      total_pages: totalPages,
    },
  };
}

export async function getAdminKomtingApplicationDetail(
  applicationIdParam: string,
  deps: KomtingServiceDeps = {}
): Promise<AdminApplicationDetail> {
  const applicationId = parseUuidParam(applicationIdParam, "application_id");
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();
  const storage = deps.storage ?? createSupabaseIdentityStorageAdapter();

  const found = await repository.getApplicationById(applicationId);
  if (!found) {
    throw new AuthError({
      status: 404,
      code: "NOT_FOUND",
      message: "Pengajuan komting tidak ditemukan.",
    });
  }

  const signedUrl = found.application.identity_photo_storage_key
    ? await storage.createSignedPhotoUrl(found.application.identity_photo_storage_key, 120)
    : null;

  return {
    ...mapApplicationRow(found.application, {
      fullName: found.fullName,
      email: found.email,
    }),
    has_identity_photo: Boolean(found.application.identity_photo_storage_key),
    identity_photo_signed_url: signedUrl,
    identity_photo_url: signedUrl,
  };
}

function parseOptionalNoteBody(rawBody: unknown): string | null {
  if (rawBody === null || rawBody === undefined) {
    return null;
  }
  if (typeof rawBody !== "object" || Array.isArray(rawBody)) {
    throw new AuthError({
      status: 400,
      code: "INVALID_REQUEST",
      message: "Body permintaan harus berupa objek JSON.",
    });
  }

  const note = (rawBody as { admin_note?: unknown }).admin_note;
  if (note === undefined || note === null) {
    return null;
  }
  if (typeof note !== "string") {
    throw new AuthError({
      status: 422,
      code: "INVALID_REQUEST",
      message: "admin_note harus berupa teks.",
      details: [{ field: "admin_note", reason: "INVALID_TYPE" }],
    });
  }
  const trimmed = note.trim();
  return trimmed || null;
}

function parseRequiredReasonBody(rawBody: unknown): string {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    throw new AuthError({
      status: 400,
      code: "INVALID_REQUEST",
      message: "Body permintaan harus berupa objek JSON.",
    });
  }

  const reason = (rawBody as { reason?: unknown }).reason;
  if (typeof reason !== "string" || reason.trim().length === 0) {
    throw new AuthError({
      status: 422,
      code: "INVALID_REQUEST",
      message: "Alasan wajib diisi.",
      details: [{ field: "reason", reason: "REQUIRED" }],
    });
  }

  return reason.trim();
}

export async function approveKomtingApplication(
  context: AuthenticatedUserContext,
  applicationIdParam: string,
  rawBody: unknown,
  requestId: string,
  deps: KomtingServiceDeps = {}
): Promise<ApprovalResult> {
  const applicationId = parseUuidParam(applicationIdParam, "application_id");
  const adminNote = parseOptionalNoteBody(rawBody);
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();

  return repository.approveApplicationAtomic({
    applicationId,
    adminUserId: context.user.id,
    adminNote,
    requestId,
  });
}

export async function rejectKomtingApplication(
  context: AuthenticatedUserContext,
  applicationIdParam: string,
  rawBody: unknown,
  requestId: string,
  deps: KomtingServiceDeps = {}
): Promise<KomtingApplication> {
  const applicationId = parseUuidParam(applicationIdParam, "application_id");
  const reason = parseRequiredReasonBody(rawBody);
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();

  return repository.rejectApplicationAtomic({
    applicationId,
    adminUserId: context.user.id,
    reason,
    requestId,
  });
}

export async function approveKomtingReplacement(
  context: AuthenticatedUserContext,
  applicationIdParam: string,
  rawBody: unknown,
  requestId: string,
  deps: KomtingServiceDeps = {}
): Promise<ApprovalResult> {
  const applicationId = parseUuidParam(applicationIdParam, "application_id");
  const adminNote = parseOptionalNoteBody(rawBody);
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();

  return repository.approveReplacementAtomic({
    applicationId,
    adminUserId: context.user.id,
    adminNote,
    requestId,
  });
}

export async function deactivateKomtingAssignment(
  context: AuthenticatedUserContext,
  assignmentIdParam: string,
  rawBody: unknown,
  requestId: string,
  deps: KomtingServiceDeps = {}
): Promise<{ success: boolean }> {
  const assignmentId = parseUuidParam(assignmentIdParam, "assignment_id");
  const reason = parseRequiredReasonBody(rawBody);
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();

  return repository.deactivateAssignmentAtomic({
    assignmentId,
    adminUserId: context.user.id,
    reason,
    requestId,
  });
}

export async function listAdminKomtingAssignments(
  requestUrl: string,
  deps: KomtingServiceDeps = {}
): Promise<{ items: AdminKomtingAssignmentListItem[]; pagination: PaginationMeta }> {
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();
  const parsed = parseListQuery(requestUrl, {
    allowedSortBy: ["started_at", "created_at", "class_name", "status"],
    defaultSortBy: "started_at",
  });

  const rawStatus = parsed.searchParams.get("status")?.trim() ?? "";
  let statusFilter: AssignmentStatus | undefined;

  if (rawStatus && rawStatus !== "ALL") {
    if (!VALID_ASSIGNMENT_STATUSES.has(rawStatus as AssignmentStatus)) {
      throw new AuthError({
        status: 400,
        code: "INVALID_REQUEST",
        message: "Filter status penugasan tidak valid.",
        details: [{ field: "status", reason: "INVALID_ENUM" }],
      });
    }
    statusFilter = rawStatus as AssignmentStatus;
  }

  const rawClassName = parsed.searchParams.get("class_name")?.trim() || undefined;
  const rawSearch = parsed.searchParams.get("search")?.trim() || undefined;

  const { items, totalItems } = await repository.listAssignments({
    status: statusFilter,
    className: rawClassName,
    search: rawSearch,
    page: parsed.page,
    pageSize: parsed.pageSize,
    sortBy: parsed.sortBy,
    sortOrder: parsed.sortOrder,
  });

  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / parsed.pageSize);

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

export async function getAdminKomtingAssignmentDetail(
  assignmentIdParam: string,
  deps: KomtingServiceDeps = {}
): Promise<AdminKomtingAssignmentDetail> {
  const assignmentId = parseUuidParam(assignmentIdParam, "assignment_id");
  const repository = deps.repository ?? createSupabaseKomtingWorkflowRepository();

  const found = await repository.getAssignmentDetailById(assignmentId);
  if (!found) {
    throw new AuthError({
      status: 404,
      code: "ASSIGNMENT_NOT_FOUND",
      message: `Penugasan komting dengan ID ${assignmentId} tidak ditemukan.`,
    });
  }

  return found;
}
