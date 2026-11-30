import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest, NextResponse } from "next/server";
import { rateConfig, subjectHash, trustedIp, type RateConfig } from "@/lib/rate-limit/identity";
import { type VercelIngressConfig } from "@/lib/rate-limit/vercel-ip";
import { rateLimitedProxy, type GatewayDeps } from "@/lib/rate-limit/gateway";

const platform: VercelIngressConfig = {
  reviewed: true,
  expectedProjectId: "prj_unitratelimit",
  vercel: "1",
  nodeEnv: "production",
  environment: "preview",
  projectId: "prj_unitratelimit",
  deploymentId: "dpl_unitratelimit",
};
const config: RateConfig = {
  namespace: "unit-vercel-testing",
  subjectSecret: "unit-only-hmac-secret-not-live-1234567890",
  ipSource: "vercel",
  vercelIngress: platform,
  cronSecret: "unit-worker-secret",
};
const uid = "11111111-1111-4111-8111-111111111111";
function request(headers: Record<string, string> = {}, path = "/auth/login") {
  return new NextRequest(`https://unit-testing.invalid/api/v1${path}`, { method: "POST", headers });
}
function dependencies(extra: GatewayDeps = {}): GatewayDeps {
  return {
    config,
    session: async () => ({ response: NextResponse.next(), authId: uid }),
    store: { consume: async () => ({ allowed: true, retry_after: 0 }) },
    ...extra,
  };
}

describe("explicit reviewed Vercel IP adapter", () => {
  it("requires source selection and review, never infers trust from platform-looking headers", () => {
    const req = request({
      "x-forwarded-for": "198.51.100.1",
      "x-vercel-id": "fake-region-id",
      "x-vercel-deployment-url": "fake.vercel.app",
      VERCEL: "1",
      "x-real-ip": "198.51.100.2",
    });
    assert.throws(() => trustedIp(req, { ...config, ipSource: undefined }));
    assert.throws(() => trustedIp(req, { ...config, ipSource: "automatic" }));
    assert.throws(() => trustedIp(req, { ...config, vercelIngress: undefined }));
    assert.throws(() =>
      trustedIp(req, { ...config, vercelIngress: { ...platform, reviewed: false } })
    );
  });

  it("rejects platform/project mismatches and local development even with VERCEL=1", () => {
    for (const change of [
      { vercel: undefined },
      { vercel: "0" },
      { nodeEnv: "development" },
      { nodeEnv: "test" },
      { environment: "development" },
      { environment: undefined },
      { expectedProjectId: undefined },
      { expectedProjectId: " ", projectId: " " },
      { projectId: "prj_other" },
      { deploymentId: "" },
    ]) {
      assert.throws(() =>
        trustedIp(request({ "x-forwarded-for": "198.51.100.1" }), {
          ...config,
          vercelIngress: { ...platform, ...change },
        })
      );
    }
    assert.equal(
      trustedIp(request({ "x-forwarded-for": "198.51.100.1" }), {
        ...config,
        vercelIngress: { ...platform, environment: "production" },
      }),
      "198.51.100.1"
    );
  });

  it("canonicalizes one platform IP, including equivalent IPv6 and mapped IPv4", () => {
    for (const [raw, canonical] of [
      ["198.51.100.1", "198.51.100.1"],
      ["2001:0DB8:0:0:0:0:0:1", "2001:db8::1"],
      ["2001:db8::1", "2001:db8::1"],
      ["::ffff:198.51.100.1", "198.51.100.1"],
      ["::ffff:c633:6401", "198.51.100.1"],
    ] as const)
      assert.equal(trustedIp(request({ "x-forwarded-for": raw }), config), canonical);
  });

  it("rejects missing, invalid and ambiguous IPs without using an alternate header", () => {
    for (const raw of [
      "",
      "unknown",
      "198.51.100.1, 203.0.113.1",
      "198.51.100.1:443",
      "[2001:db8::1]",
      "198.051.100.1",
      "999.1.2.3",
      "fe80::1%eth0",
      "2001:::1",
    ]) {
      assert.throws(() =>
        trustedIp(
          request({
            "x-forwarded-for": raw,
            "x-vercel-forwarded-for": "198.51.100.1",
            "x-real-ip": "198.51.100.1",
            "x-pinjam-client-ip": "198.51.100.1",
          }),
          config
        )
      );
    }
  });

  it("ignores unrelated spoofed headers and needs no signing secret on reviewed Vercel", async () => {
    // XFF here models the value AFTER Vercel rewrites it. Unit mocks cannot
    // prove the remote edge rewrite: that remains an explicit deployment gate.
    const keys: string[] = [];
    for (const fake of ["192.0.2.1", "192.0.2.2"]) {
      const response = await rateLimitedProxy(
        request({
          "x-forwarded-for": "198.51.100.1",
          "x-vercel-forwarded-for": fake,
          "x-real-ip": fake,
          "x-pinjam-client-ip": fake,
          "x-pinjam-ip-signature": "a".repeat(64),
          "x-vercel-id": fake,
        }),
        dependencies({
          store: {
            consume: async (_scopes, key) => {
              keys.push(key);
              return { allowed: true, retry_after: 0 };
            },
          },
        })
      );
      assert.equal(response.status, 200);
    }
    assert.equal(config.ipProxySecret, undefined);
    assert.equal(keys[0], keys[1]);
    assert.equal(keys[0], subjectHash(config, "ip", "198.51.100.1"));
  });

  it("keeps canonical identity keys stable and isolates users, projects and IPs", () => {
    const key = (ip: string) =>
      subjectHash(config, "ip", trustedIp(request({ "x-forwarded-for": ip }), config));
    assert.equal(key("::ffff:198.51.100.1"), key("198.51.100.1"));
    assert.equal(key("2001:0db8:0:0:0:0:0:1"), key("2001:db8::1"));
    assert.notEqual(key("198.51.100.1"), key("198.51.100.2"));
    assert.notEqual(key("198.51.100.1"), subjectHash(config, "user", uid));
    assert.notEqual(
      key("198.51.100.1"),
      subjectHash({ ...config, namespace: "other-project" }, "ip", "198.51.100.1")
    );
  });

  it("retains 429 with database Retry-After and 503 without identity/storage fallback", async () => {
    const req = () => request({ "x-forwarded-for": "198.51.100.1" }, "/staff-onboarding/accept");
    const quota = await rateLimitedProxy(
      req(),
      dependencies({ store: { consume: async () => ({ allowed: false, retry_after: 44 }) } })
    );
    assert.equal(quota.status, 429);
    assert.equal(quota.headers.get("Retry-After"), "44");
    let consumed = 0;
    const unavailable = await rateLimitedProxy(
      req(),
      dependencies({
        config: { ...config, vercelIngress: { ...platform, reviewed: false } },
        store: {
          consume: async () => {
            consumed++;
            return { allowed: true, retry_after: 0 };
          },
        },
      })
    );
    assert.equal(unavailable.status, 503);
    assert.equal(consumed, 0);
    for (const store of [
      {
        consume: async () => {
          throw Error("unit-private-key-do-not-expose");
        },
      },
      { consume: async () => ({ allowed: false, retry_after: 0 }) },
    ]) {
      const response = await rateLimitedProxy(req(), dependencies({ store }));
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("Retry-After"), null);
      assert.ok(!(await response.text()).includes("unit-private-key"));
    }
  });

  it("preserves verified user and authorized worker identities independent of the IP adapter", async () => {
    const keys: string[] = [];
    const deps = dependencies({
      config: { ...config, vercelIngress: { ...platform, reviewed: false } },
      store: {
        consume: async (_scopes, key) => {
          keys.push(key);
          return { allowed: true, retry_after: 0 };
        },
      },
    });
    assert.equal(
      (await rateLimitedProxy(request({ "x-forwarded-for": "spoofed" }, "/bookings"), deps)).status,
      200
    );
    assert.equal(keys[0], subjectHash(config, "user", uid));
    assert.equal(
      (
        await rateLimitedProxy(
          request({ Authorization: `Bearer ${config.cronSecret}` }, "/cron/booking-expiry"),
          deps
        )
      ).status,
      200
    );
    assert.equal(keys[1], subjectHash(config, "worker", "/api/v1/cron/booking-expiry"));
    assert.equal(
      (await rateLimitedProxy(request({ "x-cron-secret": "bad" }, "/cron/booking-expiry"), deps))
        .status,
      401
    );
    assert.equal(keys.length, 2);
  });

  it("reads configuration only from server environment and requires an exact review flag", () => {
    const values: Record<string, string> = {
      NEXT_PUBLIC_SUPABASE_URL: "https://unit-project.invalid",
      PINJAM_RATE_LIMIT_HMAC_SECRET: config.subjectSecret,
      PINJAM_RATE_LIMIT_IP_SOURCE: "vercel",
      PINJAM_RATE_LIMIT_VERCEL_INGRESS_VERIFIED: "true",
      PINJAM_RATE_LIMIT_VERCEL_PROJECT_ID: platform.expectedProjectId!,
      VERCEL: "1",
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      VERCEL_PROJECT_ID: platform.projectId!,
      VERCEL_DEPLOYMENT_ID: platform.deploymentId!,
    };
    const previous = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
    try {
      Object.assign(process.env, values);
      assert.equal(
        trustedIp(request({ "x-forwarded-for": "198.51.100.1" }), rateConfig()),
        "198.51.100.1"
      );
      process.env.PINJAM_RATE_LIMIT_VERCEL_INGRESS_VERIFIED = "TRUE";
      assert.throws(() => trustedIp(request({ "x-forwarded-for": "198.51.100.1" }), rateConfig()));
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
