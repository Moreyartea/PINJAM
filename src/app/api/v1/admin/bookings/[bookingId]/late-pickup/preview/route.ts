import { latePickupRequest } from "@/lib/loans/late-pickup-http";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  return latePickupRequest(request, (await params).bookingId, true);
}
