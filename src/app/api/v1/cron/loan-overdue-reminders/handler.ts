import { handlePost as authorizedBookingJob } from "../booking-expiry/handler";
import { enqueueReminderBatch, type ReminderRepository } from "@/lib/bookings/reminder-service";
export async function handlePost(
  request: Request,
  deps: { repository?: ReminderRepository; getSecret?: () => string } = {}
) {
  return authorizedBookingJob(request, {
    getSecret: deps.getSecret,
    processBatch: (body, id) => enqueueReminderBatch("overdue", body, id, deps.repository),
  });
}
