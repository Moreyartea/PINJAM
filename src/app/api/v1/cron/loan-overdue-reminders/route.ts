import { handlePost as authorizedBookingJob } from "../booking-expiry/route";
import { enqueueReminderBatch, type ReminderRepository } from "@/lib/bookings/reminder-service";
export const runtime = "nodejs";
export async function handlePost(
  request: Request,
  deps: { repository?: ReminderRepository; getSecret?: () => string } = {}
) {
  return authorizedBookingJob(request, {
    getSecret: deps.getSecret,
    processBatch: (body, id) => enqueueReminderBatch("overdue", body, id, deps.repository),
  });
}
export async function POST(request: Request) {
  return handlePost(request);
}
