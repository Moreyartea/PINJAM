import "server-only";
import { requireAdmin } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { correctionSessionDependencies } from "./transaction-correction-http";
import { AuthError, toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
export const managementError = (code: string, status = 400) =>
  new AuthError({
    status,
    code,
    message: "Permintaan pengelolaan ditolak. Periksa status dan data terbaru.",
  });
export function mapManagementError(e: { code?: string; message?: string }): never {
  const tag = e.message?.match(/PINJAM_MANAGEMENT:([A-Z_]+)/)?.[1];
  if (tag)
    throw managementError(
      tag,
      (
        {
          FORBIDDEN: 403,
          ACCOUNT_NOT_ACTIVE: 403,
          NOT_FOUND: 404,
          STATE_CONFLICT: 409,
          NO_CHANGE: 409,
          CLASS_IN_USE: 409,
          DUPLICATE: 409,
          IDEMPOTENCY_KEY_REUSED: 409,
          IDEMPOTENCY_KEY_EXPIRED: 409,
          TRANSACTION_CONFLICT: 409,
        } as Record<string, number>
      )[tag] ?? 400
    );
  if (["PGRST202", "42883", "42P01", "42703"].includes(e.code ?? ""))
    throw managementError("TRANSACTION_SERVICE_UNAVAILABLE", 503);
  if (["22007", "22008", "22P02"].includes(e.code ?? "")) throw managementError("INVALID_REQUEST");
  if (["23505", "40P01", "40001", "55P03", "57014"].includes(e.code ?? ""))
    throw managementError("TRANSACTION_CONFLICT", 409);
  throw managementError("DATABASE_ERROR", 500);
}
export async function managementRequest(
  request: Request,
  run: (ctx: AuthenticatedUserContext, body: unknown, id: string) => Promise<unknown>,
  deps: { sessionDeps?: SessionDependencies } = {}
) {
  const id = createRequestId();
  let response: Response;
  try {
    const ctx = await requireAdmin(request, correctionSessionDependencies(deps.sessionDeps));
    let body: unknown = null;
    if (request.method !== "GET") {
      const origin = request.headers.get("origin");
      if (
        (origin !== null && origin !== new URL(request.url).origin) ||
        (!origin && !request.headers.has("authorization"))
      )
        throw managementError("FORBIDDEN", 403);
      if (
        new URL(request.url).search ||
        request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
          "application/json"
      )
        throw managementError("INVALID_REQUEST");
      const reader = request.body?.getReader();
      if (!reader) throw managementError("INVALID_REQUEST");
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 8192) {
            await reader.cancel();
            throw managementError("INVALID_REQUEST");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      try {
        body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
      } catch {
        throw managementError("INVALID_REQUEST");
      }
    }
    const output = await run(ctx, body, id);
    response = output instanceof Response ? output : jsonSuccess(output, { requestId: id });
  } catch (e) {
    response = toSafeAuthErrorResponse(e, id);
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
