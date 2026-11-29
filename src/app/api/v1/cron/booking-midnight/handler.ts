import { handlePost as authorizedBookingJob } from "../booking-expiry/handler";
import {
  checkMidnightBookingBatch,
  type BookingMidnightRepository,
} from "@/lib/bookings/booking-midnight-service";
export async function handlePost(
  request: Request,
  deps: { repository?: BookingMidnightRepository; getSecret?: () => string } = {}
) {
  return authorizedBookingJob(request, {
    getSecret: deps.getSecret,
    processBatch: (body, id) => checkMidnightBookingBatch(body, id, deps.repository),
  });
}
