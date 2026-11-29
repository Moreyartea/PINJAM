import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { parseListQuery, parseUuidParam } from "@/lib/http/request";
import { validateCorrectionKey } from "./transaction-correction-service";
import { managementError, mapManagementError } from "./management-http";
import { strictObject, managementText } from "@/lib/staff/staff-account-service";
import type { ClassItem, AcademicPeriodItem } from "@/types/admin-management";
export type CatalogKind = "classes" | "academic-periods";
export interface CatalogRepository {
  list(
    kind: CatalogKind,
    params: ReturnType<typeof parseCatalogQuery>
  ): Promise<{ items: (ClassItem | AcademicPeriodItem)[]; total: number }>;
  mutate(
    kind: CatalogKind,
    id: string | null,
    actor: string,
    data: Json,
    key: string,
    request: string
  ): Promise<Json>;
}
export function parseCatalogQuery(kind: CatalogKind, url: string) {
  const u = new URL(url);
  const keys = ["search", "status", "page", "page_size", "sort_by", "sort_order"];
  for (const k of u.searchParams.keys())
    if (!keys.includes(k) || u.searchParams.getAll(k).length !== 1)
      throw managementError("INVALID_REQUEST");
  for (const k of ["page", "page_size"]) {
    const v = u.searchParams.get(k);
    if (v !== null && !/^[1-9][0-9]*$/.test(v)) throw managementError("INVALID_REQUEST");
  }
  const sort =
    kind === "classes"
      ? ["name", "created_at", "status"]
      : ["code", "label", "starts_on", "created_at", "status"];
  const sortBy = u.searchParams.get("sort_by"),
    order = u.searchParams.get("sort_order");
  if (
    (sortBy !== null && !sort.includes(sortBy)) ||
    (order !== null && !["asc", "desc"].includes(order))
  )
    throw managementError("INVALID_REQUEST");
  const p = parseListQuery(url, {
    allowedSortBy: sort,
    defaultSortBy: kind === "classes" ? "name" : "starts_on",
    defaultPageSize: 20,
    maxPageSize: 100,
  });
  if (!Number.isSafeInteger((p.page - 1) * p.pageSize + p.pageSize))
    throw managementError("INVALID_REQUEST");
  const status = u.searchParams.get("status");
  if (status !== null && !["ACTIVE", "INACTIVE"].includes(status))
    throw managementError("INVALID_REQUEST");
  const search = u.searchParams.get("search")?.trim() ?? "";
  if (search.length > 120 || !search.isWellFormed() || /[\u0000-\u001f\u007f*]/.test(search))
    throw managementError("INVALID_REQUEST");
  return { ...p, status: status as "ACTIVE" | "INACTIVE" | null, search };
}
export function createCatalogRepository(client = createSupabaseAdminClient()): CatalogRepository {
  return {
    async list(kind, p) {
      const table = kind === "classes" ? "classes" : "academic_periods";
      const fields =
        kind === "classes"
          ? "id,name,status,created_at,updated_at"
          : "id,code,label,starts_on,ends_on,status,created_at,updated_at";
      let q = client.from(table).select(fields, { count: "exact" });
      if (p.status) q = q.eq("status", p.status);
      if (p.search)
        q = q.ilike(
          kind === "classes" ? "name" : "label",
          "%" + p.search.replace(/[\\%_]/g, "\\$&") + "%"
        );
      const { data, count, error } = await q
        .order(p.sortBy, { ascending: p.sortOrder === "asc" })
        .order("id")
        .range((p.page - 1) * p.pageSize, p.page * p.pageSize - 1);
      if (error) mapManagementError(error);
      return {
        items: (data as unknown as (ClassItem | AcademicPeriodItem)[]) ?? [],
        total: count ?? 0,
      };
    },
    async mutate(kind, id, actor, data, key, request) {
      const { data: result, error } = await client
        .rpc("rpc_admin_catalog", {
          p_kind: kind,
          p_id: id,
          p_actor: actor,
          p_data: data,
          p_key: key,
          p_request: request,
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) mapManagementError(error);
      if (!result || typeof result !== "object" || Array.isArray(result))
        throw managementError("TRANSACTION_SERVICE_UNAVAILABLE", 503);
      return result;
    },
  };
}
function activeAdmin(ctx: AuthenticatedUserContext) {
  if (ctx.user.role !== "ADMIN" || ctx.rawUser.account_status !== "ACTIVE")
    throw managementError("FORBIDDEN", 403);
}
export async function listCatalog(
  ctx: AuthenticatedUserContext,
  kind: CatalogKind,
  url: string,
  repo?: CatalogRepository
) {
  activeAdmin(ctx);
  const p = parseCatalogQuery(kind, url);
  const r = await (repo ?? createCatalogRepository()).list(kind, p);
  return {
    items: r.items,
    pagination: {
      page: p.page,
      page_size: p.pageSize,
      total_items: r.total,
      total_pages: Math.ceil(r.total / p.pageSize),
    },
  };
}
function date(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000-") ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw managementError("INVALID_REQUEST");
  return value;
}
export async function manageCatalog(
  ctx: AuthenticatedUserContext,
  kind: CatalogKind,
  id: string | null,
  body: unknown,
  key: string | null,
  request: string,
  repo?: CatalogRepository
) {
  activeAdmin(ctx);
  if (id) parseUuidParam(id, "catalog_id");
  const safeKey = validateCorrectionKey(key);
  const fields =
    kind === "classes" ? ["name", "status"] : ["code", "label", "starts_on", "ends_on", "status"];
  if (id) fields.push("expected_updated_at");
  const b = strictObject(body, fields);
  if (!["ACTIVE", "INACTIVE"].includes(b.status as string))
    throw managementError("INVALID_REQUEST");
  let data: Record<string, Json> = { status: b.status as string };
  if (kind === "classes") data.name = managementText(b.name, 1, 120);
  else {
    const code = managementText(b.code, 2, 40).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)) throw managementError("INVALID_REQUEST");
    const start = date(b.starts_on),
      end = date(b.ends_on);
    if (end < start) throw managementError("INVALID_REQUEST");
    data = {
      ...data,
      code,
      label: managementText(b.label, 2, 120),
      starts_on: start,
      ends_on: end,
    };
  }
  if (id) {
    if (
      typeof b.expected_updated_at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T/.test(b.expected_updated_at) ||
      !Number.isFinite(Date.parse(b.expected_updated_at))
    )
      throw managementError("INVALID_REQUEST");
    data.expected_updated_at = b.expected_updated_at;
  }
  return (repo ?? createCatalogRepository()).mutate(kind, id, ctx.user.id, data, safeKey, request);
}
