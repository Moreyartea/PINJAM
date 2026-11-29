import { handleGet } from "./handler";

export async function GET(request: Request) {
  return handleGet(request);
}
