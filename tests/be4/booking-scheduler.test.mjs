import assert from "node:assert/strict";
import { it } from "node:test";
import { runBookingJobs } from "../../scripts/run-booking-jobs.mjs";
it("scheduler POSTs midnight then expiry, denies redirect, logs only safe aggregates", async () => {
  const calls = [];
  const secret = "offline-secret";
  const output = await runBookingJobs({
    origin: "http://localhost:3000",
    secret,
    fetchImpl: async (url, options) => {
      calls.push(new URL(url).pathname);
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.authorization, `Bearer ${secret}`);
      return Response.json({
        data: {
          cancelled: 0,
          needs_admin: 1,
          checked_available: 0,
          expired: 1,
          queued: 1,
          has_more: false,
        },
      });
    },
  });
  assert.deepEqual(calls, [
    "/api/v1/cron/booking-midnight",
    "/api/v1/cron/booking-expiry",
    "/api/v1/cron/booking-pickup-reminders",
    "/api/v1/cron/loan-overdue-reminders",
  ]);
  assert.ok(!JSON.stringify(output).includes(secret));
});
it("scheduler bounds draining and makes no retry on failure", async () => {
  let calls = 0;
  const output = await runBookingJobs({
    origin: "http://localhost:3000",
    secret: "offline",
    fetchImpl: async () => {
      calls++;
      return Response.json({
        data: {
          cancelled: 0,
          needs_admin: 0,
          checked_available: 0,
          expired: 0,
          queued: 0,
          has_more: true,
        },
      });
    },
  });
  assert.equal(calls, 20);
  assert.equal(output["booking-expiry"].has_more, true);
  calls = 0;
  await assert.rejects(() =>
    runBookingJobs({
      origin: "http://localhost:3000",
      secret: "offline",
      fetchImpl: async () => {
        calls++;
        return new Response("", { status: 500 });
      },
    })
  );
  assert.equal(calls, 1);
});
it("scheduler rejects non-loopback HTTP, credentials, query, and missing secret", async () => {
  for (const origin of [
    "http://example.invalid",
    "http://localhost:3001",
    "https://user:pass@example.invalid",
    "https://example.invalid/?key=secret",
  ])
    await assert.rejects(() =>
      runBookingJobs({
        origin,
        secret: "offline",
        fetchImpl: async () => {
          throw Error("must not run");
        },
      })
    );
  await assert.rejects(() => runBookingJobs({ origin: "http://localhost:3000", secret: "" }));
});
