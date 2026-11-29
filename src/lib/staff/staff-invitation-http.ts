import "server-only";
import type { NextRequest } from "next/server";
import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireAdmin } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import { parseUuidParam } from "@/lib/http/request";
import {
  assertInvitationsEnabled,
  invitationOrigin,
  createProvisioningRepository,
  createInvitationAuthGateway,
  inviteStaff,
  runProvisioning,
  safeOperation,
  acceptStaffInvitation,
  completeStaffOnboarding,
  onboardingOperation,
  staffError,
  type ProvisioningRepository,
  type InvitationAuthGateway,
} from "./staff-invitation-service";

export interface InvitationHttpDeps {
  repository?: ProvisioningRepository;
  auth?: InvitationAuthGateway;
  sessionDeps?: SessionDependencies;
  enabled?: () => void;
}
const COOKIE = "pinjam_staff_onboarding";
function noStore<T extends Response>(response: T): T {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
async function body(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw staffError("INVALID_REQUEST", 400);
  const text = await request.text();
  if (text.length > 4096) throw staffError("INVALID_REQUEST", 400);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw staffError("INVALID_REQUEST", 400);
  }
}
function only(record: unknown, keys: string[]): Record<string, unknown> {
  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record) ||
    Object.keys(record).some((key) => !keys.includes(key))
  )
    throw staffError("INVALID_REQUEST", 400);
  return record as Record<string, unknown>;
}
function sameOrigin(request: Request) {
  if (request.headers.get("origin") !== invitationOrigin()) throw staffError("FORBIDDEN", 403);
}
export async function adminInvitationRequest(
  request: Request,
  action: "create" | "list" | "get" | "retry",
  id?: string,
  deps: InvitationHttpDeps = {}
) {
  const requestId = createRequestId();
  try {
    const context = await requireAdmin(request, deps.sessionDeps);
    (deps.enabled ?? assertInvitationsEnabled)();
    if (new URL(request.url).search) throw staffError("INVALID_REQUEST", 400);
    if (
      (action === "create" || action === "retry") &&
      (request.headers.has("origin") || !request.headers.has("authorization"))
    )
      sameOrigin(request);
    const repo = deps.repository ?? createProvisioningRepository();
    if (action === "create") {
      const result = await inviteStaff(
        context,
        await body(request),
        request.headers.get("Idempotency-Key"),
        requestId,
        repo,
        deps.auth ?? createInvitationAuthGateway()
      );
      return noStore(
        jsonSuccess(result, { status: result.status === "ACTIVE" ? 200 : 202, requestId })
      );
    }
    if (new URL(request.url).search) throw staffError("INVALID_REQUEST", 400);
    if (action === "list")
      return noStore(jsonSuccess((await repo.list()).map(safeOperation), { requestId }));
    const op = await repo.get(parseUuidParam(id ?? "", "operation_id"));
    if (!op) throw staffError("NOT_FOUND", 404);
    if (action === "get") return noStore(jsonSuccess(safeOperation(op), { requestId }));
    const payload = only(await body(request), ["resend"]);
    if (payload.resend !== undefined && typeof payload.resend !== "boolean")
      throw staffError("INVALID_REQUEST", 400);
    const result = await runProvisioning(
      op,
      context.user.id,
      requestId,
      repo,
      deps.auth ?? createInvitationAuthGateway(),
      payload.resend === true
    );
    return noStore(
      jsonSuccess(result, { status: result.status === "ACTIVE" ? 200 : 202, requestId })
    );
  } catch (error) {
    return noStore(toSafeAuthErrorResponse(error, requestId));
  }
}
export async function staffOnboardingRequest(
  request: NextRequest,
  action: "accept" | "status" | "complete",
  deps: InvitationHttpDeps = {}
) {
  const requestId = createRequestId();
  try {
    (deps.enabled ?? assertInvitationsEnabled)();
    if (new URL(request.url).search) throw staffError("INVALID_REQUEST", 400);
    if (action !== "status") sameOrigin(request);
    const repo = deps.repository ?? createProvisioningRepository();
    if (action === "accept") {
      const payload = only(await body(request), ["token_hash", "type"]);
      if (
        typeof payload.token_hash !== "string" ||
        (payload.type !== "invite" && payload.type !== "recovery")
      )
        throw staffError("INVITATION_INVALID", 401);
      const grant = await acceptStaffInvitation(
        payload.token_hash,
        payload.type,
        requestId,
        repo,
        deps.auth ?? createInvitationAuthGateway()
      );
      const response = jsonSuccess({ ready: true }, { requestId });
      response.cookies.set(COOKIE, grant, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api/v1/staff-onboarding",
        maxAge: 900,
      });
      return noStore(response);
    }
    const grant = request.cookies.get(COOKIE)?.value ?? "";
    if (action === "status") {
      const op = await onboardingOperation(grant, repo);
      return noStore(
        jsonSuccess(
          { ready: op.status === "ACCEPTED", completed: op.status === "ACTIVE", email: op.email },
          { requestId }
        )
      );
    }
    const payload = only(await body(request), ["password"]);
    await completeStaffOnboarding(
      grant,
      payload.password,
      requestId,
      repo,
      deps.auth ?? createInvitationAuthGateway()
    );
    const response = jsonSuccess({ success: true, login_required: true }, { requestId });
    response.cookies.set(COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/v1/staff-onboarding",
      maxAge: 0,
    });
    return noStore(response);
  } catch (error) {
    return noStore(toSafeAuthErrorResponse(error, requestId));
  }
}
