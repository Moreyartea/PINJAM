import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireAdmin } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import { createRequestId, jsonList } from "@/lib/http/response";
import {
  listAdminStaff,
  type StaffManagementRepository,
} from "@/lib/staff/staff-management-service";

export async function handleGet(
  request: Request,
  deps: { sessionDeps?: SessionDependencies; repository?: StaffManagementRepository } = {}
) {
  const requestId = createRequestId();
  try {
    const context = await requireAdmin(request, deps.sessionDeps);
    const result = await listAdminStaff(context, request.url, deps.repository);
    return jsonList(result.items, result.pagination, { requestId });
  } catch (error) {
    return toSafeAuthErrorResponse(error, requestId);
  }
}

export async function GET(request: Request) {
  return handleGet(request);
}

export async function POST(request: Request) {
  const { adminInvitationRequest } = await import("@/lib/staff/staff-invitation-http");
  return adminInvitationRequest(request, "create");
}
