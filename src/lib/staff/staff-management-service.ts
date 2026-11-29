import "server-only";

import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { parseListQuery } from "@/lib/http/request";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { AdminStaffListItem, AccountStatus } from "@/types/domain";

const STATUSES: readonly AccountStatus[] = [
  "ACTIVE",
  "INACTIVE",
  "PENDING_VERIFICATION",
  "REJECTED",
];
const SORT_FIELDS = ["created_at", "full_name", "email", "account_status"] as const;

export function parseStaffListQuery(requestUrl: string) {
  const url = new URL(requestUrl);
  const allowed = new Set(["search", "status", "page", "page_size", "sort_by", "sort_order"]);
  function invalid(field: string): never {
    throw new AuthError({
      status: 400,
      code: "INVALID_REQUEST",
      message: "Parameter daftar STAFF tidak valid.",
      details: [{ field, reason: "INVALID_QUERY" }],
    });
  }
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) invalid(key);
  }
  for (const key of ["page", "page_size"]) {
    const value = url.searchParams.get(key);
    if (value !== null && !/^[1-9]\d*$/.test(value)) invalid(key);
  }
  for (const key of ["sort_by", "sort_order"]) {
    const value = url.searchParams.get(key);
    if (
      value !== null &&
      (key === "sort_by"
        ? !SORT_FIELDS.includes(value as (typeof SORT_FIELDS)[number])
        : !["asc", "desc"].includes(value))
    )
      invalid(key);
  }
  const parsed = parseListQuery(requestUrl, {
    allowedSortBy: SORT_FIELDS,
    defaultSortBy: "created_at",
    defaultPageSize: 20,
    maxPageSize: 100,
  });
  if (!Number.isSafeInteger((parsed.page - 1) * parsed.pageSize + parsed.pageSize)) invalid("page");
  const status = url.searchParams.get("status");
  if (status !== null && !STATUSES.includes(status as AccountStatus)) invalid("status");
  const search = url.searchParams.get("search")?.trim() ?? "";
  // Only literal name/email text reaches the PostgREST OR expression.
  if (search.length > 120 || (search && !/^[\p{L}\p{M}\p{N} @._+'’\-]+$/u.test(search)))
    invalid("search");
  return {
    page: parsed.page,
    pageSize: parsed.pageSize,
    sortBy: parsed.sortBy as (typeof SORT_FIELDS)[number],
    sortOrder: parsed.sortOrder,
    status: status as AccountStatus | null,
    search,
  };
}

export interface StaffManagementRepository {
  list(
    params: ReturnType<typeof parseStaffListQuery>
  ): Promise<{ items: AdminStaffListItem[]; totalItems: number }>;
}

export function createStaffManagementRepository(
  admin = createSupabaseAdminClient()
): StaffManagementRepository {
  return {
    async list(params) {
      let query = admin
        .from("users")
        .select("id,full_name,email,role,account_status,created_at,updated_at", { count: "exact" })
        .eq("role", "STAFF");
      if (params.status) query = query.eq("account_status", params.status);
      if (params.search) {
        const literal = params.search.replaceAll("_", "\\_");
        query = query.or(`full_name.ilike.%${literal}%,email.ilike.%${literal}%`);
      }
      const from = (params.page - 1) * params.pageSize;
      const { data, count, error } = await query
        .order(params.sortBy, { ascending: params.sortOrder === "asc" })
        .order("id", { ascending: true })
        .range(from, from + params.pageSize - 1);
      if (error)
        throw new AuthError({
          status: 500,
          code: "DATABASE_ERROR",
          message: "Gagal memuat daftar akun STAFF.",
        });
      return {
        items: (data ?? [])
          .filter((row) => row.role === "STAFF")
          .map((row) => ({
            id: row.id,
            full_name: row.full_name,
            email: row.email,
            role: "STAFF" as const,
            account_status: row.account_status,
            created_at: row.created_at,
            updated_at: row.updated_at,
          })),
        totalItems: count ?? 0,
      };
    },
  };
}

export async function listAdminStaff(
  context: AuthenticatedUserContext,
  requestUrl: string,
  repository?: StaffManagementRepository
) {
  if (context.user.role !== "ADMIN" || context.rawUser.account_status !== "ACTIVE") {
    throw new AuthError({
      status: 403,
      code: "FORBIDDEN",
      message: "Hanya ADMIN aktif yang dapat melihat daftar STAFF.",
    });
  }
  const params = parseStaffListQuery(requestUrl);
  const result = await (repository ?? createStaffManagementRepository()).list(params);
  return {
    items: result.items,
    pagination: {
      page: params.page,
      page_size: params.pageSize,
      total_items: result.totalItems,
      total_pages: Math.ceil(result.totalItems / params.pageSize),
    },
  };
}
