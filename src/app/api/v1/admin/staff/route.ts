import { handleGet } from "./handler";

export async function GET(request: Request) {
  return handleGet(request);
}

export async function POST(request: Request) {
  const { adminInvitationRequest } = await import("@/lib/staff/staff-invitation-http");
  return adminInvitationRequest(request, "create");
}
