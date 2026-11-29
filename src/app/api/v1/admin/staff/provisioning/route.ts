import { adminInvitationRequest } from "@/lib/staff/staff-invitation-http";
export async function GET(request: Request) {
  return adminInvitationRequest(request, "list", undefined);
}
