import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createRequestId, jsonError } from "@/lib/http/response";
import { updateSupabaseSessionWithIdentity } from "@/lib/supabase/middleware";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ratePlan } from "./policy";
import { rateConfig, subjectHash, trustedIp, safeEqual, type RateConfig } from "./identity";
import { createRateStore, parseRateDecision, type RateStore } from "./store";
export interface GatewayDeps {
  config?: RateConfig;
  store?: RateStore;
  session?: () => Promise<{
    response: NextResponse;
    authId: string | null;
    authRateLimited?: boolean;
  }>;
  isActiveAdmin?: (authId: string) => Promise<boolean>;
}
function failure(status: number, code: string): NextResponse {
  const response = jsonError({
    status,
    code,
    message:
      (
        {
          RATE_LIMITED: "Terlalu banyak request. Silakan tunggu sebelum mencoba kembali.",
          RATE_LIMIT_UNAVAILABLE: "Layanan pembatasan request belum siap. Jangan ulang otomatis.",
          AUTH_REQUIRED: "Sesi atau kredensial yang valid diperlukan.",
          FORBIDDEN: "Akses ditolak.",
          INVALID_REQUEST: "Path permintaan tidak valid.",
        } as Record<string, string>
      )[code] ?? "Permintaan ditolak.",
    requestId: createRequestId(),
  });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
function preserveCookies(response: NextResponse, refreshed?: NextResponse): NextResponse {
  for (const cookie of refreshed?.cookies.getAll() ?? []) response.cookies.set(cookie);
  return response;
}
async function activeAdmin(authId: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient()
    .from("users")
    .select("role,account_status")
    .eq("auth_provider_user_id", authId)
    .maybeSingle();
  if (error) throw Error("Authorization unavailable");
  return data?.role === "ADMIN" && data.account_status === "ACTIVE";
}
/** Additional quota gate only. Every original route authorization/validation remains required. */
export async function rateLimitedProxy(
  request: NextRequest,
  deps: GatewayDeps = {}
): Promise<NextResponse> {
  let plan;
  try {
    plan = ratePlan(request.url, request.method);
  } catch {
    return failure(400, "INVALID_REQUEST");
  }
  const session = deps.session ?? (() => updateSupabaseSessionWithIdentity(request));
  if (!plan) return (await session()).response;
  let refreshed: NextResponse | undefined;
  try {
    const config = deps.config ?? rateConfig();
    let type: "user" | "ip" | "worker", identity: string;
    if (plan.kind === "ip") {
      type = "ip";
      identity = trustedIp(request, config);
    } else if (plan.kind === "worker") {
      const authorization = request.headers.get("authorization") ?? "";
      const bearer = /^Bearer\s+(\S+)$/i.exec(authorization.trim())?.[1] ?? "";
      const emailWorker = plan.path === "/api/v1/cron/email-outbox";
      const secretValid = Boolean(
        config.cronSecret &&
        (safeEqual(bearer, config.cronSecret) ||
          (emailWorker && safeEqual(request.headers.get("x-cron-secret") ?? "", config.cronSecret)))
      );
      if (!secretValid) {
        if (!emailWorker)
          return failure(
            config.cronSecret ? 401 : 503,
            config.cronSecret ? "AUTH_REQUIRED" : "RATE_LIMIT_UNAVAILABLE"
          );
        const verified = await session();
        refreshed = verified.response;
        if (verified.authRateLimited)
          return preserveCookies(failure(429, "RATE_LIMITED"), refreshed);
        if (!verified.authId) return preserveCookies(failure(401, "AUTH_REQUIRED"), refreshed);
        if (!(await (deps.isActiveAdmin ?? activeAdmin)(verified.authId)))
          return preserveCookies(failure(403, "FORBIDDEN"), refreshed);
      }
      type = "worker";
      identity = plan.path; // one shared bucket per endpoint, not per secret/session
    } else {
      const verified = await session();
      refreshed = verified.response;
      if (verified.authRateLimited) return preserveCookies(failure(429, "RATE_LIMITED"), refreshed);
      if (
        !verified.authId ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(verified.authId)
      )
        return preserveCookies(failure(401, "AUTH_REQUIRED"), refreshed);
      type = "user";
      identity = verified.authId;
    }
    const result = parseRateDecision(
      await (deps.store ?? createRateStore()).consume(
        plan.scopes,
        subjectHash(config, type, identity)
      )
    );
    if (!result.allowed) {
      const denied = failure(429, "RATE_LIMITED");
      denied.headers.set("Retry-After", String(result.retry_after));
      for (const cookie of refreshed?.cookies.getAll() ?? []) denied.cookies.set(cookie);
      return denied;
    }
    // Keep refreshed cookies and headers. Worker authorization remains in its route.
    return (
      refreshed ??
      (plan.kind === "worker"
        ? NextResponse.next({ request: { headers: request.headers } })
        : (await session()).response)
    );
  } catch {
    const unavailable = failure(503, "RATE_LIMIT_UNAVAILABLE");
    for (const cookie of refreshed?.cookies.getAll() ?? []) unavailable.cookies.set(cookie);
    return unavailable;
  }
}
