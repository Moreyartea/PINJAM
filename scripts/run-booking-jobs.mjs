// Optional scheduler entry point. Not run on import; no Supabase/Auth access or email delivery.
import { pathToFileURL } from "node:url";
export async function runBookingJobs({ origin, secret, fetchImpl = fetch }) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw Error("INVALID_JOB_ORIGIN");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname) &&
        url.port === "3000")
    )
  )
    throw Error("INVALID_JOB_ORIGIN");
  if (typeof secret !== "string" || !secret.trim()) throw Error("MISSING_CRON_SECRET");
  const output = {};
  for (const job of [
    "booking-midnight",
    "booking-expiry",
    "booking-pickup-reminders",
    "loan-overdue-reminders",
  ]) {
    let batches = 0,
      backlog = true;
    const totals = { expired: 0, cancelled: 0, needs_admin: 0, checked_available: 0, queued: 0 };
    while (backlog && batches < 5) {
      // No request retry after HTTP/network failure. A future scheduled invocation can safely resume.
      const response = await fetchImpl(new URL(`/api/v1/cron/${job}`, url.origin), {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ batch_size: 100 }),
      });
      if (!response.ok) throw Error("BOOKING_JOB_REQUEST_FAILED");
      const { data } = await response.json();
      const keys =
        job === "booking-expiry"
          ? ["expired"]
          : job === "loan-overdue-reminders" || job === "booking-pickup-reminders"
            ? ["queued"]
            : ["cancelled", "needs_admin", "checked_available"];
      if (
        !data ||
        typeof data.has_more !== "boolean" ||
        keys.some((key) => !Number.isInteger(data[key]) || data[key] < 0 || data[key] > 100)
      )
        throw Error("INVALID_JOB_RESPONSE");
      for (const key of keys) totals[key] += data[key];
      backlog = data.has_more;
      batches++;
    }
    output[job] = { ...totals, batches, has_more: backlog };
  }
  return output;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw Error("NO_CLI_ARGUMENTS_ALLOWED");
    console.log(
      JSON.stringify({
        status: "COMPLETED",
        jobs: await runBookingJobs({
          origin: process.env.PINJAM_BOOKING_JOBS_ORIGIN,
          secret: process.env.CRON_SECRET,
        }),
      })
    );
  } catch {
    // Never print exception causes: fetch errors can contain URLs or headers from third-party clients.
    console.error(
      JSON.stringify({ status: "STOP", code: "BOOKING_JOBS_FAILED", retryAutomatically: false })
    );
    process.exitCode = 1;
  }
}
