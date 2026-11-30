import { handlePost } from "./handler";

export async function POST(
  request: Request,
  context: { params: Promise<{ maintenanceId: string }> }
) {
  return handlePost(request, context);
}
