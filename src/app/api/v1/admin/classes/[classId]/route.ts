import { managementRequest } from "@/lib/admin/management-http";
import { manageCatalog } from "@/lib/admin/catalog-service";
export async function PATCH(request: Request, context: { params: Promise<{ classId: string }> }) {
  const params = await context.params;
  return managementRequest(request, (ctx, body, id) =>
    manageCatalog(ctx, "classes", params.classId, body, request.headers.get("idempotency-key"), id)
  );
}
