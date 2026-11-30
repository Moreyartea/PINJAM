import { registrationHandler } from "@/lib/komting/registration-service";
export async function GET(request: Request) {
  return registrationHandler(request, "classes");
}
