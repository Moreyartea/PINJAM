import { adminInvitationRequest } from "@/lib/staff/staff-invitation-http";
export async function GET(request: Request, context: { params: Promise<{ operationId: string }> }) {
  return adminInvitationRequest(request, "get", (await context.params).operationId);
}
