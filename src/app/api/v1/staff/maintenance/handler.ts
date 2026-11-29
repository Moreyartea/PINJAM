import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireStaffOrAdmin } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import { createRequestId, jsonList } from "@/lib/http/response";
import {
  listStaffMaintenance,
  type MaintenanceServiceDeps,
} from "@/lib/maintenance/maintenance-service";

export interface StaffMaintenanceRouteDeps {
  sessionDeps?: SessionDependencies;
  serviceDeps?: MaintenanceServiceDeps;
}

export async function handleGet(request: Request, deps: StaffMaintenanceRouteDeps = {}) {
  const requestId = createRequestId();

  try {
    const context = await requireStaffOrAdmin(request, deps.sessionDeps);
    const result = await listStaffMaintenance(context, request.url, deps.serviceDeps);
    return jsonList(result.items, result.pagination, { status: 200, requestId });
  } catch (error) {
    return toSafeAuthErrorResponse(error, requestId);
  }
}
