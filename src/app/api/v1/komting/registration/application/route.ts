import { registrationHandler } from "@/lib/komting/registration-service";
export async function POST(request: Request) {
  return registrationHandler(request, "application");
}
