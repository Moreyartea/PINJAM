import "server-only";
import { requireAdmin } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import { correctionSessionDependencies } from "@/lib/admin/transaction-correction-http";
import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import {
  confirmLatePickup,
  previewLatePickup,
  lateError,
  type LatePickupRepository,
} from "./late-pickup-service";
export async function latePickupRequest(
  request: Request,
  id: string,
  preview = false,
  deps: { sessionDeps?: SessionDependencies; repository?: LatePickupRepository } = {}
) {
  const requestId = createRequestId();
  let res: Response;
  try {
    const ctx = await requireAdmin(request, correctionSessionDependencies(deps.sessionDeps));
    if (request.method !== "POST" || new URL(request.url).search)
      throw lateError("INVALID_REQUEST");
    const origin = request.headers.get("origin");
    if (
      (origin !== null && origin !== new URL(request.url).origin) ||
      (!origin && !request.headers.has("authorization"))
    )
      throw lateError("FORBIDDEN");
    if (
      request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
      "application/json"
    )
      throw lateError("INVALID_REQUEST");
    const reader = request.body?.getReader();
    if (!reader) throw lateError("INVALID_REQUEST");
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 65536) {
          await reader.cancel();
          throw lateError("INVALID_REQUEST");
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)));
    } catch {
      throw lateError("INVALID_REQUEST");
    }
    res = jsonSuccess(
      preview
        ? await previewLatePickup(ctx, id, body, deps.repository)
        : await confirmLatePickup(
            ctx,
            id,
            body,
            request.headers.get("Idempotency-Key"),
            requestId,
            deps.repository
          ),
      { requestId }
    );
  } catch (e) {
    res = toSafeAuthErrorResponse(e, requestId);
  }
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
