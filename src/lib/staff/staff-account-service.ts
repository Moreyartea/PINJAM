import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { parseUuidParam } from "@/lib/http/request";
import { validateCorrectionKey } from "@/lib/admin/transaction-correction-service";
import { managementError, mapManagementError } from "@/lib/admin/management-http";
import type { Json } from "@/lib/supabase/database.types";
export type StaffAction = "rename" | "activate" | "deactivate";
export interface StaffAccountRepository {
  mutate(
    id: string,
    actor: string,
    action: StaffAction,
    data: Json,
    key: string,
    request: string
  ): Promise<Json>;
}
export function createStaffAccountRepository(
  client = createSupabaseAdminClient()
): StaffAccountRepository {
  return {
    async mutate(id, actor, action, data, key, request) {
      const { data: result, error } = await client
        .rpc("rpc_admin_manage_staff", {
          p_user: id,
          p_actor: actor,
          p_action: action,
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
export function strictObject(body: unknown, required: string[], optional: string[] = []) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !required.every((k) => Object.hasOwn(body, k)) ||
    Object.keys(body).some((k) => ![...required, ...optional].includes(k))
  )
    throw managementError("INVALID_REQUEST");
  return body as Record<string, unknown>;
}
export function managementText(value: unknown, min: number, max: number) {
  if (typeof value !== "string" || !value.isWellFormed() || /[\u0000-\u001f\u007f]/.test(value))
    throw managementError("INVALID_REQUEST");
  const x = value.trim();
  if (Array.from(x).length < min || Array.from(x).length > max)
    throw managementError("INVALID_REQUEST");
  return x;
}
export async function manageStaff(
  ctx: AuthenticatedUserContext,
  id: string,
  action: StaffAction,
  body: unknown,
  key: string | null,
  request: string,
  repo?: StaffAccountRepository
) {
  if (ctx.user.role !== "ADMIN" || ctx.rawUser.account_status !== "ACTIVE")
    throw managementError("FORBIDDEN", 403);
  parseUuidParam(id, "staff_id");
  const safeKey = validateCorrectionKey(key);
  let data: Json;
  if (action === "rename") {
    const b = strictObject(body, ["full_name", "expected_value"]);
    if (
      typeof b.expected_value !== "string" ||
      !b.expected_value.isWellFormed() ||
      b.expected_value.includes("\0")
    )
      throw managementError("INVALID_REQUEST");
    data = { full_name: managementText(b.full_name, 2, 120), expected_value: b.expected_value };
  } else {
    const b = strictObject(body, ["reason", "confirmed"]);
    if (b.confirmed !== true) throw managementError("INVALID_REQUEST");
    data = { reason: managementText(b.reason, 10, 1000), confirmed: true };
  }
  return (repo ?? createStaffAccountRepository()).mutate(
    id,
    ctx.user.id,
    action,
    data,
    safeKey,
    request
  );
}
