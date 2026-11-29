import type { NextRequest } from "next/server";
import { staffOnboardingRequest } from "@/lib/staff/staff-invitation-http";
export async function POST(request: NextRequest) {
  return staffOnboardingRequest(request, "complete");
}
