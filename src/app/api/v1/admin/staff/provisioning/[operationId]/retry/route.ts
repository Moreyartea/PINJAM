import { adminInvitationRequest } from "@/lib/staff/staff-invitation-http";
export async function POST(
  request: Request,
  context: { params: Promise<{ operationId: string }> }
) {
  return adminInvitationRequest(request, "retry", (await context.params).operationId);
}
