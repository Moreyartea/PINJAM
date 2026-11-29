import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { requireStaffOrAdmin } from "@/lib/auth/guards";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import { getStaffLoanReturnSummary } from "@/lib/loans/return-service";

import { handleStaffReturn } from "@/lib/loans/return-http";

interface RouteParams {
  params: Promise<{ loanId: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const requestId = createRequestId();

  try {
    const context = await requireStaffOrAdmin(request);
    const { loanId } = await params;
    const summary = await getStaffLoanReturnSummary(context, loanId);
    return jsonSuccess(summary, { requestId });
  } catch (error) {
    return toSafeAuthErrorResponse(error, requestId);
  }
}

export async function POST(request: Request, { params }: RouteParams) {
  return handleStaffReturn(request, params);
}
