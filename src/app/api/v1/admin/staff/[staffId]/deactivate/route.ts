import { managementRequest } from "@/lib/admin/management-http";
import { manageStaff } from "@/lib/staff/staff-account-service";
export async function POST(request: Request, context: { params: Promise<{ staffId: string }> }) {
  const { staffId } = await context.params;
  return managementRequest(request, (ctx, body, id) =>
    manageStaff(ctx, staffId, "deactivate", body, request.headers.get("idempotency-key"), id)
  );
}
