import { AuthError, toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireStaffOrAdmin } from "@/lib/auth/guards";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import { previewLatePickup, createLatePickupRepository } from "@/lib/loans/late-pickup-service";
import { hashQrPayload, createSupabaseQrRepository } from "@/lib/qr/qr-service";
import { requireCorrectionAdmin } from "@/lib/admin/transaction-correction-service";
import { validateScannedQr } from "@/lib/qr/qr-service";

export async function POST(request: Request) {
  const requestId = createRequestId();

  try {
    const context = await requireStaffOrAdmin(request);
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      throw new AuthError({
        status: 400,
        code: "INVALID_REQUEST",
        message: "Body harus berupa objek JSON yang valid.",
      });
    }

    const record = rawBody as Record<string, unknown>;
    if(record.action==="LATE_PICKUP"){
      requireCorrectionAdmin(context);
      if(Object.keys(record).some(k=>!["action","qr_payload"].includes(k))||typeof record.qr_payload!=="string")throw new AuthError({status:400,code:"INVALID_REQUEST",message:"Preview QR tidak valid."});
      const token=await createSupabaseQrRepository().findTokenWithDetailsByHash(hashQrPayload(record.qr_payload));
      if(!token)throw new AuthError({status:422,code:"QR_INVALID",message:"QR tidak ditemukan."});
      const res=await previewLatePickup(context,token.booking_id,{qr_payload:record.qr_payload},createLatePickupRepository());
      const response=jsonSuccess(res,{requestId});response.headers.set("Cache-Control","no-store");return response;
    }
    const res = await validateScannedQr({
      qrPayload: String(record.qr_payload ?? ""),
      action: record.action as "PICKUP" | "RETURN",
      requestId,
    });

    return jsonSuccess(res, { requestId });
  } catch (error) {
    return toSafeAuthErrorResponse(error, requestId);
  }
}
