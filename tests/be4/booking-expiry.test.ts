import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { handlePost } from "@/app/api/v1/cron/booking-expiry/handler";
import {
  createBookingExpiryRepository,
  expireBookingBatch,
  type BookingExpiryResult,
} from "@/lib/bookings/booking-expiry-service";
import { renderEmail } from "@/lib/email/templates";
const result: BookingExpiryResult = {
  expired: 1,
  batch_size: 100,
  has_more: false,
  server_time: "2026-11-28T00:00:00Z",
  job_audit_log_id: "11111111-1111-4111-8111-111111111111",
};
const secret = "offline-worker-secret";
const req = (
  body = "{}",
  headers: Record<string, string> = {},
  url = "http://localhost:3000/api/v1/cron/booking-expiry",
  method = "POST"
) =>
  new Request(url, {
    method,
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", ...headers },
    ...(method === "POST" ? { body } : {}),
  });
describe("booking expiry worker HTTP", () => {
  it("requires scheduler bearer and performs no session/Auth calls", async () => {
    let calls = 0;
    const deps = {
      getSecret: () => secret,
      repository: {
        expire: async () => {
          calls++;
          return result;
        },
      },
    };
    for (const authorization of ["", "Bearer wrong", `Basic ${secret}`]) {
      const r = await handlePost(req("{}", { authorization }), deps);
      assert.equal(r.status, 401);
      assert.ok(!(await r.text()).includes(secret));
    }
    assert.equal(calls, 0);
    const r = await handlePost(req(), deps);
    assert.equal(r.status, 200);
    assert.equal(calls, 1);
    const json = await r.json();
    assert.deepEqual(json.data, result);
    assert.ok(json.meta.request_id);
    assert.equal(r.headers.get("cache-control"), "no-store");
  });
  it("missing cron config fails closed", async () => {
    assert.equal((await handlePost(req(), { getSecret: () => "" })).status, 503);
  });
  it("denies query/cookie/cross-origin/wrong content-type and malformed/oversize JSON", async () => {
    const deps = {
      getSecret: () => secret,
      repository: {
        expire: async () => {
          throw Error("must not execute");
        },
      },
    };
    for (const r of [
      req("{}", {}, "http://localhost:3000/api/v1/cron/booking-expiry?batch_size=1"),
      req("{}", { cookie: "session=offline" }),
      req("{}", { origin: "https://untrusted.invalid" }),
      req("{}", { "content-type": "text/plain" }),
      req("{"),
      req(" ".repeat(1025)),
      req("{}", {}, undefined, "GET"),
    ]) {
      assert.equal((await handlePost(r, deps)).status, 400);
    }
  });
  it("sanitizes database/network exceptions", async () => {
    const r = await handlePost(req(), {
      getSecret: () => secret,
      repository: {
        expire: async () => {
          throw Error("secret database failure");
        },
      },
    });
    assert.equal(r.status, 500);
    assert.ok(!(await r.text()).includes("secret database failure"));
  });
});
describe("booking expiry service/RPC boundary", () => {
  it("validates exact body allowlist and batch bounds", async () => {
    for (const body of [
      null,
      [],
      true,
      { batch_size: null },
      { batch_size: 0 },
      { batch_size: 501 },
      { batch_size: 1.5 },
      { batch_size: "1" },
      { actor: "ADMIN" },
      { now: "2099-01-01" },
      { batch_size: 1, force: true },
    ])
      await assert.rejects(
        () =>
          expireBookingBatch(body, "req_offline", {
            expire: async () => {
              throw Error("not reached");
            },
          }),
        { code: "INVALID_REQUEST" }
      );
  });
  it("defaults100 and accepts1/500 without caller-provided time", async () => {
    for (const body of [{}, { batch_size: 1 }, { batch_size: 500 }]) {
      let seen = 0;
      await expireBookingBatch(body, "req_offline", {
        expire: async (size, id) => {
          seen = size;
          assert.equal(id, "req_offline");
          return result;
        },
      });
      assert.equal(seen, body.batch_size ?? 100);
    }
  });
  it("uses one exact RPC with deadline and never REST fallback/retry", async () => {
    let calls = 0;
    const c = {
      rpc: (name: string, args: unknown) => {
        calls++;
        assert.equal(name, "rpc_expire_bookings");
        assert.deepEqual(args, { p_batch_size: 100, p_request_id: "req_offline" });
        return {
          abortSignal: async (signal: AbortSignal) => {
            assert.ok(signal instanceof AbortSignal);
            return { data: result, error: null };
          },
        };
      },
    };
    assert.deepEqual(
      await createBookingExpiryRepository(c as unknown as SupabaseClient<Database>).expire(
        100,
        "req_offline"
      ),
      result
    );
    assert.equal(calls, 1);
  });
  for (const [sqlCode, status, code] of [
    ["PGRST202", 503, "TRANSACTION_SERVICE_UNAVAILABLE"],
    ["42883", 503, "TRANSACTION_SERVICE_UNAVAILABLE"],
    ["40P01", 409, "TRANSACTION_CONFLICT"],
    ["55P03", 409, "TRANSACTION_CONFLICT"],
    ["57014", 409, "TRANSACTION_CONFLICT"],
    ["23505", 500, "DATABASE_ERROR"],
  ] as const)
    it(`safe SQL mapping ${sqlCode}`, async () => {
      let calls = 0;
      const c = {
        rpc: () => {
          calls++;
          return {
            abortSignal: async () => ({
              data: null,
              error: { code: sqlCode, message: "private database details" },
            }),
          };
        },
      };
      await assert.rejects(
        () =>
          createBookingExpiryRepository(c as unknown as SupabaseClient<Database>).expire(
            100,
            "req_offline"
          ),
        (e: unknown) => {
          const a = e as { status: number; code: string; message: string };
          return a.status === status && a.code === code && !a.message.includes("private");
        }
      );
      assert.equal(calls, 1);
    });
  it("rejects ambiguous/invalid result without retry", async () => {
    for (const data of [
      null,
      {},
      [],
      { ...result, expired: -1 },
      { ...result, expired: 501 },
      { ...result, batch_size: 10 },
      { ...result, has_more: "false" },
      { ...result, server_time: "invalid" },
    ]) {
      const c = { rpc: () => ({ abortSignal: async () => ({ data, error: null }) }) };
      await assert.rejects(
        () =>
          createBookingExpiryRepository(c as unknown as SupabaseClient<Database>).expire(
            100,
            "req_offline"
          ),
        { code: "TRANSACTION_SERVICE_UNAVAILABLE" }
      );
    }
  });
  it("renders expiry notification with escaped content and actual expiry semantics", () => {
    const message = renderEmail("BOOKING_EXPIRED", {
      booking_code: "<offline-booking>",
      expired_at: "2026-11-28T00:00Z",
    });
    assert.ok(message.html.includes("&lt;offline-booking&gt;"));
    assert.ok(!message.html.includes("<offline-booking>"));
    assert.ok(message.text.includes("ADMIN"));
    assert.ok(!message.text.includes("dibatalkan"));
    assert.throws(() => renderEmail("BOOKING_EXPIRED", {}));
  });
});

import {
  checkMidnightBookingBatch,
  createBookingMidnightRepository,
  type BookingMidnightResult,
} from "@/lib/bookings/booking-midnight-service";
import { handlePost as midnightPost } from "@/app/api/v1/cron/booking-midnight/handler";
const midnight: BookingMidnightResult = {
  cancelled: 1,
  checked_available: 0,
  needs_admin: 2,
  batch_size: 100,
  has_more: false,
  server_time: result.server_time,
  job_audit_log_id: result.job_audit_log_id,
};
describe("midnight worker", () => {
  it("shares cron-only auth and strict validation without calling expiry", async () => {
    let calls = 0;
    const deps = {
      getSecret: () => secret,
      repository: {
        check: async (size: number, id: string) => {
          calls++;
          assert.equal(size, 100);
          assert.ok(id.startsWith("req_"));
          return midnight;
        },
      },
    };
    assert.equal((await midnightPost(req("{}", { authorization: "" }), deps)).status, 401);
    assert.equal((await midnightPost(req('{"now":"2099-01-01"}'), deps)).status, 400);
    assert.equal(calls, 0);
    const response = await midnightPost(req(), deps);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, midnight);
    assert.equal(calls, 1);
  });
  it("uses exact midnight RPC, no REST DML", async () => {
    const c = {
      rpc: (name: string, args: unknown) => {
        assert.equal(name, "rpc_check_midnight_bookings");
        assert.deepEqual(args, { p_batch_size: 100, p_request_id: "req_test" });
        return { abortSignal: async () => ({ data: midnight, error: null }) };
      },
    };
    assert.deepEqual(
      await createBookingMidnightRepository(c as unknown as SupabaseClient<Database>).check(
        100,
        "req_test"
      ),
      midnight
    );
  });
  it("rejects caller-provided time/decision/status", async () => {
    for (const body of [{ date: "2026-11-28" }, { force: true }, { midnight_status: "BORROWED" }])
      await assert.rejects(() => checkMidnightBookingBatch(body, "req_test"), {
        code: "INVALID_REQUEST",
      });
  });
  it("fails closed on missing RPC and invalid result", async () => {
    for (const reply of [
      { data: null, error: { code: "42883", message: "private" } },
      { data: { ...midnight, cancelled: 101 }, error: null },
      { data: null, error: null },
    ]) {
      const c = { rpc: () => ({ abortSignal: async () => reply }) };
      await assert.rejects(
        () =>
          createBookingMidnightRepository(c as unknown as SupabaseClient<Database>).check(
            100,
            "req_test"
          ),
        { code: "TRANSACTION_SERVICE_UNAVAILABLE" }
      );
    }
  });
});
