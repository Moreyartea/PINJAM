import { managementRequest } from "@/lib/admin/management-http";
import { manageCatalog, listCatalog } from "@/lib/admin/catalog-service";
import { jsonList } from "@/lib/http/response";
export async function GET(request: Request) {
  return managementRequest(request, async (ctx, _body, id) => {
    const r = await listCatalog(ctx, "academic-periods", request.url);
    return jsonList(r.items, r.pagination, { requestId: id });
  });
}
export async function POST(request: Request) {
  return managementRequest(request, (ctx, body, id) =>
    manageCatalog(ctx, "academic-periods", null, body, request.headers.get("idempotency-key"), id)
  );
}
