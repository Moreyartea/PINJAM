import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest, NextResponse } from "next/server";
import { ratePlan } from "@/lib/rate-limit/policy";
import { rateLimitedProxy, type GatewayDeps } from "@/lib/rate-limit/gateway";
import {
  canonicalIp,
  ipSignature,
  subjectHash,
  trustedIp,
  type RateConfig,
} from "@/lib/rate-limit/identity";
import { createRateStore } from "@/lib/rate-limit/store";
const uid = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222";
const config: RateConfig = {
  namespace: "unit-testing",
  subjectSecret: "unit-only-counter-secret-not-live-123456789",
  ipSource: "signed",
  ipProxySecret: "unit-only-ingress-secret-not-live-123456789",
  cronSecret: "unit-cron-secret",
};
function req(path: string, method = "POST", headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000/api/v1${path}`, {
    method,
    headers,
    body:
      method === "GET" || method === "HEAD" || method === "OPTIONS"
        ? undefined
        : '{"confirmed":true}',
  });
}
function deps(extra: GatewayDeps = {}): GatewayDeps {
  return {
    config,
    session: async () => ({ response: NextResponse.next(), authId: uid }),
    store: { consume: async () => ({ allowed: true, retry_after: 0 }) },
    ...extra,
  };
}
function signed(request: NextRequest, ip = "198.51.100.1") {
  const stamp = String(Math.floor(Date.now() / 1000));
  request.headers.set("x-pinjam-client-ip", ip);
  request.headers.set("x-pinjam-ip-time", stamp);
  request.headers.set(
    "x-pinjam-ip-signature",
    ipSignature(config.ipProxySecret!, ip, stamp, request.method, new URL(request.url).pathname)
  );
  return request;
}
describe("rate scope coverage", () => {
  it("covers existing and025 endpoints without trusting content type or arbitrary resource IDs", () => {
    for (const path of [
      "/komting/applications",
      "/komting/registration/profile",
      "/komting/registration/application",
      "/staff/loans/id/return",
    ])
      assert.deepEqual(ratePlan(`http://localhost/api/v1${path}`, "POST")?.scopes, [
        "sensitive_mutation",
        "registration_upload",
      ]);
    for (const path of [
      "/bookings",
      "/staff/bookings/id/pickup",
      "/admin/transactions/id/corrections",
      "/admin/projectors",
      "/staff/projectors/id/maintenance",
    ])
      assert.deepEqual(ratePlan(`http://localhost/api/v1${path}`, "POST")?.scopes, [
        "sensitive_mutation",
      ]);
    for (const path of ["/admin/staff/provisioning", "/admin/staff/provisioning/id/retry"])
      assert.deepEqual(ratePlan(`http://localhost/api/v1${path}`, "POST")?.scopes, [
        "sensitive_mutation",
        "staff_email",
      ]);
  });
  it("treats QR and read-only QR preview as QR rather than a business mutation", () => {
    assert.deepEqual(ratePlan("http://localhost/api/v1/staff/qr/validate", "POST")?.scopes, ["qr"]);
    assert.deepEqual(ratePlan("http://localhost/api/v1/komting/bookings/id/qr", "HEAD")?.scopes, [
      "qr",
    ]);
    assert.deepEqual(
      ratePlan("http://localhost/api/v1/admin/bookings/id/late-pickup/preview", "POST")?.scopes,
      ["qr"]
    );
    assert.equal(ratePlan("http://localhost/api/v1/projectors", "GET"), null);
    assert.equal(ratePlan("http://localhost/api/v1/auth/logout", "POST"), null);
    assert.equal(ratePlan("http://localhost/api/v1/bookings", "OPTIONS"), null);
  });
  it("normalizes encoded static segments and rejects encoded path separators", () => {
    assert.ok(
      ratePlan("http://localhost/api/v1/%61dmin/staff/provisioning/", "POST")?.scopes.includes(
        "staff_email"
      )
    );
    assert.throws(() => ratePlan("http://localhost/api/v1/admin%2fstaff/provisioning", "POST"));
  });
});
describe("trusted identities and quota gate", () => {
  it("uses a verified Auth UUID, never claimed actor fields, JWT bytes or forwarding headers", async () => {
    const hashes: string[] = [];
    for (const token of ["token-one", "token-two"]) {
      const request = req("/bookings", "POST", {
        Authorization: `Bearer ${token}`,
        "x-user-id": other,
        "x-forwarded-for": "203.0.113.99",
      });
      const result = await rateLimitedProxy(
        request,
        deps({
          store: {
            consume: async (_s, h) => {
              hashes.push(h);
              return { allowed: true, retry_after: 0 };
            },
          },
        })
      );
      assert.equal(result.status, 200);
      assert.equal(request.bodyUsed, false);
    }
    assert.equal(hashes[0], hashes[1]);
    assert.equal(hashes[0], subjectHash(config, "user", uid));
    assert.notEqual(subjectHash(config, "user", uid), subjectHash(config, "user", other));
  });
  it("returns429, valid Retry-After and safe envelope before body/business processing", async () => {
    const request = req("/staff/loans/id/return");
    const response = await rateLimitedProxy(
      request,
      deps({ store: { consume: async () => ({ allowed: false, retry_after: 23 }) } })
    );
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "23");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const body = await response.json();
    assert.equal(body.error.code, "RATE_LIMITED");
    assert.ok(body.meta.request_id);
    assert.equal(request.bodyUsed, false);
    assert.ok(!JSON.stringify(body).includes(uid));
    assert.ok(!JSON.stringify(body).includes(config.subjectSecret));
  });
  it("preserves refreshed cookies on a quota rejection", async () => {
    const refreshed = NextResponse.next();
    refreshed.cookies.set("unit-session", "unit-cookie", { httpOnly: true });
    const response = await rateLimitedProxy(
      req("/bookings"),
      deps({
        session: async () => ({ response: refreshed, authId: uid }),
        store: { consume: async () => ({ allowed: false, retry_after: 1 }) },
      })
    );
    assert.equal(response.cookies.get("unit-session")?.value, "unit-cookie");
  });
  it("fails closed on missing identity, storage failure and malformed quota replies", async () => {
    let consumed = 0;
    const d = deps({
      session: async () => ({ response: NextResponse.next(), authId: null }),
      store: {
        consume: async () => {
          consumed++;
          return { allowed: true, retry_after: 0 };
        },
      },
    });
    assert.equal((await rateLimitedProxy(req("/bookings"), d)).status, 401);
    assert.equal(consumed, 0);
    for (const store of [
      {
        consume: async () => {
          throw Error("private-provider-token");
        },
      },
      { consume: async () => ({ allowed: false, retry_after: 0 }) },
    ]) {
      const r = await rateLimitedProxy(req("/bookings"), deps({ store }));
      assert.equal(r.status, 503);
      assert.equal(r.headers.get("Retry-After"), null);
      assert.ok(!(await r.text()).includes("private-provider"));
    }
  });
  it("preserves provider429 without inventing a retry delay", async () => {
    const r = await rateLimitedProxy(
      req("/bookings"),
      deps({
        session: async () => ({
          response: NextResponse.next(),
          authId: null,
          authRateLimited: true,
        }),
      })
    );
    assert.equal(r.status, 429);
    assert.equal(r.headers.get("Retry-After"), null);
  });
  it("never accepts X-Forwarded-For, Host/Origin localhost or an unsigned IP", async () => {
    let consumed = 0;
    const d = deps({
      store: {
        consume: async () => {
          consumed++;
          return { allowed: true, retry_after: 0 };
        },
      },
    });
    for (const headers of [
      { "x-forwarded-for": "127.0.0.1" },
      { "x-real-ip": "127.0.0.1", Origin: "http://localhost:3000" },
      { "x-pinjam-client-ip": "198.51.100.1" },
    ] as Record<string, string>[])
      assert.equal((await rateLimitedProxy(req("/auth/login", "POST", headers), d)).status, 503);
    assert.equal(consumed, 0);
  });
  it("accepts an ingress-signed IP and ignores forged forwarding metadata", async () => {
    const hashes: string[] = [];
    for (const xff of ["192.0.2.1", "192.0.2.2"]) {
      const request = signed(req("/auth/login", "POST", { "x-forwarded-for": xff }));
      assert.equal(
        (
          await rateLimitedProxy(
            request,
            deps({
              store: {
                consume: async (_s, h) => {
                  hashes.push(h);
                  return { allowed: true, retry_after: 0 };
                },
              },
            })
          )
        ).status,
        200
      );
    }
    assert.equal(hashes[0], hashes[1]);
    assert.equal(hashes[0], subjectHash(config, "ip", "198.51.100.1"));
  });
  it("rejects IP/signature/time tampering and path replay; canonicalizes IPv6", () => {
    const request = signed(req("/auth/login"));
    request.headers.set("x-pinjam-client-ip", "198.51.100.2");
    assert.throws(() => trustedIp(request, config));
    const stale = signed(req("/auth/login"));
    stale.headers.set("x-pinjam-ip-time", "1000000000");
    assert.throws(() => trustedIp(stale, config));
    const replay = req("/staff-onboarding/accept");
    for (const [k, v] of signed(req("/auth/login")).headers) replay.headers.set(k, v);
    assert.throws(() => trustedIp(replay, config));
    assert.equal(canonicalIp("2001:0DB8:0:0:0:0:0:1"), canonicalIp("2001:db8::1"));
    assert.equal(canonicalIp("::ffff:198.51.100.1"), "198.51.100.1");
    assert.throws(() => canonicalIp("198.51.100.1,203.0.113.1"));
  });
  it("requires explicit IP signing configuration instead of generating a fallback key", async () => {
    const response = await rateLimitedProxy(
      signed(req("/staff-onboarding/accept")),
      deps({ config: { ...config, ipProxySecret: undefined } })
    );
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), null);
  });
  it("rates workers only after authorization; all callers share one bucket per endpoint", async () => {
    const hashes: string[] = [];
    const d = deps({
      isActiveAdmin: async () => true,
      store: {
        consume: async (_s, h) => {
          hashes.push(h);
          return { allowed: true, retry_after: 0 };
        },
      },
    });
    assert.equal(
      (
        await rateLimitedProxy(
          req("/cron/booking-expiry", "POST", { Authorization: "Bearer bad" }),
          d
        )
      ).status,
      401
    );
    assert.equal(hashes.length, 0);
    await rateLimitedProxy(
      req("/cron/email-outbox", "POST", { Authorization: `Bearer ${config.cronSecret}` }),
      d
    );
    await rateLimitedProxy(
      req("/cron/email-outbox", "POST", { Authorization: "Bearer admin-session" }),
      d
    );
    assert.equal(hashes[0], hashes[1]);
    await rateLimitedProxy(
      req("/cron/email-outbox", "POST", {
        Authorization: `Bearer ${config.cronSecret}`,
        "x-cron-secret": "invalid-extra-header",
      }),
      d
    );
    assert.equal(hashes[0], hashes[2]);
    assert.equal(
      (
        await rateLimitedProxy(
          req("/cron/email-outbox"),
          deps({ isActiveAdmin: async () => false })
        )
      ).status,
      403
    );
    await rateLimitedProxy(
      req("/cron/booking-expiry", "POST", { Authorization: `Bearer ${config.cronSecret}` }),
      d
    );
    assert.notEqual(hashes[0], hashes.at(-1));
  });
});
describe("shared store protocol", () => {
  it("calls only one RPC with hashed identity and never retries/falls back", async () => {
    const calls: unknown[] = [];
    const fake = {
      from() {
        throw Error("No REST fallback");
      },
      rpc(name: string, args: unknown) {
        calls.push({ name, args });
        return {
          retry(enabled: boolean) {
            assert.equal(enabled, false);
            return this;
          },
          abortSignal() {
            return Promise.resolve({ data: { allowed: false, retry_after: 60 }, error: null });
          },
        };
      },
    } as unknown as Parameters<typeof createRateStore>[0];
    const hash = subjectHash(config, "user", uid);
    assert.deepEqual(await createRateStore(fake).consume(["qr"], hash), {
      allowed: false,
      retry_after: 60,
    });
    assert.deepEqual(calls, [
      { name: "rpc_consume_rate_limits", args: { p_scopes: ["qr"], p_subject_hash: hash } },
    ]);
  });
});
