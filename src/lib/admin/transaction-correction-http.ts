import "server-only";
import { createSupabaseAuthUserRepository } from "@/lib/auth/sync-user";
import type { AuthUserRepository } from "@/lib/auth/types";
import { requireAdmin } from "@/lib/auth/guards";
import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import type { SessionDependencies } from "@/lib/auth/session";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import {
  correctTransaction,
  correctionError,
  getCorrectionContext,
  type CorrectionRepository,
} from "./transaction-correction-service";
export interface CorrectionHttpDeps {
  sessionDeps?: SessionDependencies;
  repository?: CorrectionRepository;
}
// Corrections must not silently relink or modify the ADMIN profile during auth sync.
export function correctionSessionDependencies(deps: SessionDependencies = {}): SessionDependencies {
  let source: AuthUserRepository | undefined;
  const repository = () => (source ??= deps.userRepository ?? createSupabaseAuthUserRepository());
  return {
    ...deps,
    userRepository: {
      staffSession: (...args) => repository().staffSession?.(...args) ?? Promise.resolve(false),
      findByAuthProviderUserId: (id) => repository().findByAuthProviderUserId(id),
      findActiveKomtingAssignment: (id) => repository().findActiveKomtingAssignment(id),
      linkUnlinkedUserByEmail: async () => {
        throw correctionError("FORBIDDEN");
      },
      updateEmail: async () => {
        throw correctionError("FORBIDDEN");
      },
    },
  };
}
export async function correctionRequest(
  request: Request,
  id: string,
  deps: CorrectionHttpDeps = {}
) {
  const requestId = createRequestId();
  let response: Response;
  try {
    const context = await requireAdmin(request, correctionSessionDependencies(deps.sessionDeps));
    if (new URL(request.url).search) throw correctionError("INVALID_REQUEST");
    if (request.method === "GET") {
      response = jsonSuccess(await getCorrectionContext(context, id, deps.repository), {
        requestId,
      });
    } else {
      if (request.method !== "POST") throw correctionError("INVALID_REQUEST");
      // Credentialed browser/cookie requests must be same-origin. Bearer CLI without Origin is allowed.
      const origin = request.headers.get("origin");
      if (
        (origin !== null && origin !== new URL(request.url).origin) ||
        (!origin && !request.headers.has("authorization"))
      )
        throw correctionError("FORBIDDEN");
      if (
        request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
      )
        throw correctionError("INVALID_REQUEST");
      const reader = request.body?.getReader();
      if (!reader) throw correctionError("INVALID_REQUEST");
      const parts: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 65536) {
            await reader.cancel();
            throw correctionError("INVALID_REQUEST");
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
        throw correctionError("INVALID_REQUEST");
      }
      response = jsonSuccess(
        await correctTransaction(
          context,
          id,
          body,
          request.headers.get("Idempotency-Key"),
          requestId,
          deps.repository
        ),
        { requestId }
      );
    }
  } catch (error) {
    response = toSafeAuthErrorResponse(error, requestId);
  }
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
