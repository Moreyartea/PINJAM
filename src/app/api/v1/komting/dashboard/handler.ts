import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireRole } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import {
  getKomtingDashboardData,
  type KomtingDashboardServiceDeps,
} from "@/lib/komting/komting-dashboard-service";

export interface KomtingDashboardRouteDeps {
  sessionDeps?: SessionDependencies;
  dashboardDeps?: KomtingDashboardServiceDeps;
}

export async function handleGet(request: Request, deps: KomtingDashboardRouteDeps = {}) {
  const requestId = createRequestId();

  try {
    const context = await requireRole(["KOMTING"], request, deps.sessionDeps);
    const summary = await getKomtingDashboardData(context, deps.dashboardDeps);
    return jsonSuccess(summary, { status: 200, requestId });
  } catch (error) {
    return toSafeAuthErrorResponse(error, requestId);
  }
}
