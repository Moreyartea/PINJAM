import { requireRole } from "@/lib/auth/guards";
import { correctionSessionDependencies } from "@/lib/admin/transaction-correction-http";
import { createCatalogRepository, parseCatalogQuery } from "@/lib/admin/catalog-service";
import { managementError } from "@/lib/admin/management-http";
import { createRequestId, jsonList } from "@/lib/http/response";
import { toSafeAuthErrorResponse } from "@/lib/auth/errors";
export async function GET(request: Request) {
  const id = createRequestId();
  let response: Response;
  try {
    await requireRole(["KOMTING", "STAFF", "ADMIN"], request, correctionSessionDependencies());
    const u = new URL(request.url);
    if (u.searchParams.has("status")) throw managementError("INVALID_REQUEST");
    u.searchParams.set("status", "ACTIVE");
    const p = parseCatalogQuery("classes", u.href);
    const r = await createCatalogRepository().list("classes", p);
    response = jsonList(
      r.items,
      {
        page: p.page,
        page_size: p.pageSize,
        total_items: r.total,
        total_pages: Math.ceil(r.total / p.pageSize),
      },
      { requestId: id }
    );
  } catch (e) {
    response = toSafeAuthErrorResponse(e, id);
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
