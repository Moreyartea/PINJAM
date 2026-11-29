import { timingSafeEqual } from "node:crypto";
import { getCronSecret } from "@/lib/config/server-env";
import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import {
  expireBookingBatch,
  expiryError,
  type BookingExpiryRepository,
} from "@/lib/bookings/booking-expiry-service";
export const runtime = "nodejs";
export async function handlePost(
  request: Request,
  deps: {
    repository?: BookingExpiryRepository;
    getSecret?: () => string;
    processBatch?: (body: unknown, requestId: string) => Promise<unknown>;
  } = {}
) {
  const requestId = createRequestId();
  let response: Response;
  try {
    const secret = (deps.getSecret ?? getCronSecret)();
    if (!secret)
      throw expiryError(503, "TRANSACTION_SERVICE_UNAVAILABLE", "Worker belum dikonfigurasi.");
    const header = request.headers.get("authorization") ?? "";
    const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
    const expected = Buffer.from(secret),
      provided = Buffer.from(supplied);
    if (
      !provided.length ||
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    )
      throw expiryError(401, "AUTH_REQUIRED", "Kredensial worker diperlukan.");
    if (
      request.method !== "POST" ||
      new URL(request.url).search ||
      request.headers.has("cookie") ||
      (request.headers.has("origin") &&
        request.headers.get("origin") !== new URL(request.url).origin) ||
      request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
    )
      throw expiryError(
        400,
        "INVALID_REQUEST",
        "Gunakan POST JSON server-to-server tanpa query/cookie."
      );
    const reader = request.body?.getReader();
    if (!reader) throw expiryError(400, "INVALID_REQUEST", "Body JSON diperlukan.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1024) {
          await reader.cancel();
          throw expiryError(400, "INVALID_REQUEST", "Body terlalu besar.");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    } catch {
      throw expiryError(400, "INVALID_REQUEST", "JSON tidak valid.");
    }
    response = jsonSuccess(
      await (deps.processBatch ?? ((b, id) => expireBookingBatch(b, id, deps.repository)))(
        body,
        requestId
      ),
      {
        requestId,
      }
    );
  } catch (error) {
    response = toSafeAuthErrorResponse(error, requestId);
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
export async function POST(request: Request) {
  return handlePost(request);
}
