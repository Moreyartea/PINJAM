import { handlePost } from "./handler";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectorId: string }> }
) {
  return handlePost(request, context);
}
