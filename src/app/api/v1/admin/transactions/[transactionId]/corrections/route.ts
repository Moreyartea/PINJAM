import { correctionRequest } from "@/lib/admin/transaction-correction-http";
type RouteContext = { params: Promise<{ transactionId: string }> };
export async function GET(request: Request, { params }: RouteContext) {
  return correctionRequest(request, (await params).transactionId);
}
export async function POST(request: Request, { params }: RouteContext) {
  return correctionRequest(request, (await params).transactionId);
}
