import { AuthError, toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireStaffOrAdmin } from "@/lib/auth/guards";
import type { SessionDependencies } from "@/lib/auth/session";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import { confirmStaffReturn, type ReturnServiceDeps } from "@/lib/loans/return-service";

export async function handleStaffReturn(
  request: Request,
  params: Promise<{ loanId: string }>,
  deps: { sessionDeps?: SessionDependencies; serviceDeps?: ReturnServiceDeps } = {}
) {
  const requestId = createRequestId();

  try {
    const context = await requireStaffOrAdmin(request, deps.sessionDeps);
    const { loanId } = await params;

    const contentType = request.headers.get("content-type") || "";
    let parsedBody: Record<string, unknown> = {};

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData().catch(() => null);
      if (!formData) {
        throw new AuthError({
          status: 400,
          code: "INVALID_REQUEST",
          message: "Data form-data tidak valid.",
        });
      }

      parsedBody = {
        confirmed:
          formData.getAll("confirmed").length === 1 && formData.get("confirmed") === "true",
        returned_by: formData.get("returned_by")?.toString() || undefined,
        representative_name: formData.get("representative_name")?.toString() || undefined,
        projector_condition: formData.get("projector_condition")?.toString() || undefined,
        accessories_condition: formData.get("accessories_condition")?.toString() || undefined,
        unit_disposition: formData.get("unit_disposition")?.toString() || undefined,
        note: formData.get("note")?.toString() || undefined,
        qr_payload: formData.get("qr_payload")?.toString() || undefined,
        evidence_photo_storage_key:
          formData.get("evidence_photo_storage_key")?.toString() || undefined,
        fine_amount:
          formData.get("fine_amount") !== null ? Number(formData.get("fine_amount")) : undefined,
        fine_notes: formData.get("fine_notes")?.toString() || undefined,
        evidence_photo: formData.get("evidence_photo") || undefined,
      };
    } else {
      const rawBody = await request.json().catch(() => null);
      if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
        throw new AuthError({
          status: 400,
          code: "INVALID_REQUEST",
          message: "Body permintaan harus berupa JSON yang valid.",
        });
      }
      parsedBody = rawBody as Record<string, unknown>;
    }

    const idempotencyKey =
      request.headers.get("Idempotency-Key") ?? request.headers.get("idempotency-key");

    const result = await confirmStaffReturn(
      context,
      loanId,
      parsedBody,
      idempotencyKey,
      requestId,
      deps.serviceDeps
    );

    return jsonSuccess(result.body.data, { status: result.status, requestId });
  } catch (error) {
    return toSafeAuthErrorResponse(error, requestId);
  }
}
