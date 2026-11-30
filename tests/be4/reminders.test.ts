import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  createReminderRepository,
  enqueueReminderBatch,
  type ReminderResult,
} from "@/lib/bookings/reminder-service";
import { handlePost } from "@/app/api/v1/cron/loan-overdue-reminders/handler";
import { renderEmail } from "@/lib/email/templates";
const secret = "offline-secret";
const result: ReminderResult = {
  queued: 1,
  batch_size: 100,
  has_more: false,
  server_time: "2026-11-28T00:00:00Z",
  job_audit_log_id: "11111111-1111-4111-8111-111111111111",
};
const req = (body = "{}", authorization = `Bearer ${secret}`) =>
  new Request("http://localhost:3000/api/v1/cron/loan-overdue-reminders", {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body,
  });
describe("reminder producer", () => {
  it("scheduler secret required, no mutation or Auth fallback for unauthorized caller", async () => {
    let calls = 0;
    const deps = {
      getSecret: () => secret,
      repository: {
        enqueue: async () => {
          calls++;
          return result;
        },
      },
    };
    assert.equal((await handlePost(req("{}", ""), deps)).status, 401);
    assert.equal(calls, 0);
    const response = await handlePost(req(), deps);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, result);
    assert.equal(calls, 1);
  });
  it("rejects caller schedule, time, actor or recurring override", async () => {
    for (const body of [
      { lead_minutes: 30 },
      { now: "2099" },
      { recurring: true },
      { actor: "ADMIN" },
      { batch_size: 501 },
    ])
      await assert.rejects(() => enqueueReminderBatch("overdue", body, "req_test"), {
        code: "INVALID_REQUEST",
      });
  });
  it("calls exact overdue RPC once with server request ID and timeout", async () => {
    let calls = 0;
    const c = {
      rpc: (name: string, args: unknown) => {
        calls++;
        assert.equal(name, "rpc_enqueue_overdue_reminders");
        assert.deepEqual(args, { p_batch_size: 100, p_request_id: "req_test" });
        return {
          abortSignal: async (signal: AbortSignal) => {
            assert.ok(signal);
            return { data: result, error: null };
          },
        };
      },
    };
    assert.deepEqual(
      await createReminderRepository(c as unknown as SupabaseClient<Database>).enqueue(
        "overdue",
        100,
        "req_test"
      ),
      result
    );
    assert.equal(calls, 1);
  });
  for (const [pg, status, code] of [
    ["42883", 503, "TRANSACTION_SERVICE_UNAVAILABLE"],
    ["40P01", 409, "TRANSACTION_CONFLICT"],
    ["55P03", 409, "TRANSACTION_CONFLICT"],
    ["57014", 409, "TRANSACTION_CONFLICT"],
    ["23514", 500, "DATABASE_ERROR"],
  ] as const)
    it(`maps ${pg} safely without REST fallback`, async () => {
      let calls = 0;
      const c = {
        rpc: () => {
          calls++;
          return {
            abortSignal: async () => ({
              data: null,
              error: { code: pg, message: "private provider/SQL information" },
            }),
          };
        },
      };
      await assert.rejects(
        () =>
          createReminderRepository(c as unknown as SupabaseClient<Database>).enqueue(
            "overdue",
            100,
            "req_test"
          ),
        (e: unknown) => {
          const x = e as { code: string; status: number; message: string };
          return x.code === code && x.status === status && !x.message.includes("private");
        }
      );
      assert.equal(calls, 1);
    });
  it("rejects empty, ambiguous or invalid responses without retry", async () => {
    for (const data of [
      null,
      {},
      [],
      { ...result, queued: 101 },
      { ...result, has_more: "false" },
      { ...result, server_time: "invalid" },
    ]) {
      const c = { rpc: () => ({ abortSignal: async () => ({ data, error: null }) }) };
      await assert.rejects(
        () =>
          createReminderRepository(c as unknown as SupabaseClient<Database>).enqueue(
            "overdue",
            100,
            "req_test"
          ),
        { code: "TRANSACTION_SERVICE_UNAVAILABLE" }
      );
    }
  });
  it("escapes template data, includes due time and never states automatic return/fine", () => {
    const r = renderEmail("LOAN_OVERDUE_REMINDER", {
      booking_code: "<offline>",
      estimated_return_at: "2026-11-28T03:00:00Z",
    });
    assert.ok(r.html.includes("&lt;offline&gt;"));
    assert.ok(!r.html.includes("<offline>"));
    assert.ok(r.text.includes("tetap aktif"));
    assert.ok(r.text.includes("2026-11-28"));
    assert.throws(() => renderEmail("LOAN_OVERDUE_REMINDER", {}));
  });
});

import { processOutboxBatch } from "@/lib/email/outbox-service";
import { MockEmailProvider } from "@/lib/email/providers/mock-provider";
import type { OutboxItem } from "@/lib/email/types";
for (const eventType of ["LOAN_OVERDUE_REMINDER", "BOOKING_PICKUP_REMINDER"] as const)
  it(`existing consumer ${eventType} reuses provider idempotency key after lost SENT update`, async () => {
    const provider = new MockEmailProvider();
    let failSent = true;
    const item: OutboxItem = {
      id: result.job_audit_log_id,
      event_type: eventType,
      recipient: "original-komting@offline.invalid",
      payload: {
        booking_code: "OFFLINE",
        estimated_return_at: "2026-11-28T03:00Z",
        start_at: "2026-11-28T03:00Z",
        pickup_window_start_at: "2026-11-28T02:30Z",
        pickup_window_end_at: "2026-11-28T03:15Z",
      },
      deduplication_key:
        eventType === "LOAN_OVERDUE_REMINDER"
          ? "loan_overdue_reminder:offline"
          : "booking_pickup_reminder:offline",
      status: "PROCESSING",
      attempt_count: 1,
      next_attempt_at: "2026-11-28T00:00Z",
      locked_at: "2026-11-28T00:00Z",
      last_error: null,
      sent_at: null,
      created_at: "2026-11-28T00:00Z",
      updated_at: "2026-11-28T00:00Z",
    };
    const client = {
      rpc: async (name: string) => {
        assert.equal(name, "rpc_claim_email_outbox_batch");
        return { data: item.status === "SENT" ? [] : [{ ...item }], error: null };
      },
      from: (table: string) => {
        assert.equal(table, "email_outbox");
        return {
          update: (patch: Partial<OutboxItem>) => ({
            eq: async () => {
              if (failSent) {
                failSent = false;
                return { error: { code: "offline_update_failure" } };
              }
              Object.assign(item, patch);
              return { error: null };
            },
          }),
        };
      },
    };
    const one = await processOutboxBatch({
      adminClient: client as unknown as SupabaseClient<Database>,
      provider,
    });
    assert.equal(one.failed, 1);
    const two = await processOutboxBatch({
      adminClient: client as unknown as SupabaseClient<Database>,
      provider,
    });
    assert.equal(two.sent, 1);
    assert.equal(provider.getSentMessages().length, 1);
    assert.equal(provider.getSentMessages()[0]?.idempotencyKey, item.deduplication_key);
    assert.equal(item.status, "SENT");
  });

import { handlePost as pickupPost } from "@/app/api/v1/cron/booking-pickup-reminders/handler";
describe("approved pickup reminder", () => {
  it("uses pickup-only server route and cannot override30-minute policy", async () => {
    let calls = 0;
    const deps = {
      getSecret: () => secret,
      repository: {
        enqueue: async (kind: string, size: number) => {
          calls++;
          assert.equal(kind, "pickup");
          assert.equal(size, 100);
          return result;
        },
      },
    };
    assert.equal((await pickupPost(req('{"lead_minutes":15}'), deps)).status, 400);
    assert.equal(calls, 0);
    assert.equal((await pickupPost(req(), deps)).status, 200);
    assert.equal(calls, 1);
  });
  it("calls exact pickup RPC once", async () => {
    const client = {
      rpc: (name: string) => {
        assert.equal(name, "rpc_enqueue_pickup_reminders");
        return { abortSignal: async () => ({ data: result, error: null }) };
      },
    };
    assert.deepEqual(
      await createReminderRepository(client as unknown as SupabaseClient<Database>).enqueue(
        "pickup",
        100,
        "req_test"
      ),
      result
    );
  });
  it("renders original app QR instruction and actual pickup window without token", () => {
    const r = renderEmail("BOOKING_PICKUP_REMINDER", {
      booking_code: "<pickup>",
      start_at: "2026-11-28T01:00Z",
      pickup_window_start_at: "2026-11-28T00:45Z",
      pickup_window_end_at: "2026-11-28T01:15Z",
    });
    assert.ok(r.html.includes("&lt;pickup&gt;"));
    assert.ok(r.text.includes("00:45"));
    assert.ok(r.text.includes("QR asli"));
    assert.throws(() => renderEmail("BOOKING_PICKUP_REMINDER", {}));
  });
});

it("unsupported SQL isolation maps to409 for both producers without retry", async () => {
  for (const kind of ["pickup", "overdue"] as const) {
    let calls = 0;
    const client = {
      rpc: () => {
        calls++;
        return {
          abortSignal: async () => ({
            data: null,
            error: { code: "P0001", message: "PINJAM_REMINDER:TRANSACTION_CONFLICT" },
          }),
        };
      },
    };
    await assert.rejects(
      () =>
        createReminderRepository(client as unknown as SupabaseClient<Database>).enqueue(
          kind,
          100,
          "req_isolation"
        ),
      { status: 409, code: "TRANSACTION_CONFLICT" }
    );
    assert.equal(calls, 1);
  }
});
