import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest, NextResponse } from "next/server";
import { rateConfig, subjectHash, trustedIp, type RateConfig } from "@/lib/rate-limit/identity";
import { type CloudflareIngressConfig } from "@/lib/rate-limit/cloudflare-ip";
import { rateLimitedProxy, type GatewayDeps } from "@/lib/rate-limit/gateway";

const platform: CloudflareIngressConfig = {
  reviewed: true,
  nodeEnv: "production",
  expectedWorkerName: "pinjam-worker",
  workerName: "pinjam-worker",
};

const config: RateConfig = {
  namespace: "unit-cloudflare-testing",
  subjectSecret: "unit-only-hmac-secret-not-live-1234567890-min32b",
  ipSource: "cloudflare",
  cloudflareIngress: platform,
  cronSecret: "unit-worker-secret",
};

const uid = "22222222-2222-4222-8222-222222222222";

function request(headers: Record<string, string> = {}, path = "/auth/login") {
  const reqHeaders: Record<string, string> = {
    "cf-ray": "8f1234567890abcd-SIN",
    ...headers,
  };
  return new NextRequest(`https://unit-testing.invalid/api/v1${path}`, { method: "POST", headers: reqHeaders });
}

function dependencies(extra: GatewayDeps = {}): GatewayDeps {
  return {
    config,
    session: async () => ({ response: NextResponse.next(), authId: uid }),
    store: { consume: async () => ({ allowed: true, retry_after: 0 }) },
    ...extra,
  };
}

describe("explicit reviewed Cloudflare IP adapter", () => {
  it("requires source selection and review, never infers trust from request headers", () => {
    const req = request({
      "cf-connecting-ip": "198.51.100.1",
      "cf-ray": "8f1234567890abcd-SIN",
    });
    assert.throws(() => trustedIp(req, { ...config, ipSource: undefined }));
    assert.throws(() => trustedIp(req, { ...config, ipSource: "automatic" }));
    assert.throws(() => trustedIp(req, { ...config, ipSource: "unknown" }));
    assert.throws(() => trustedIp(req, { ...config, cloudflareIngress: undefined }));
    assert.throws(() =>
      trustedIp(req, { ...config, cloudflareIngress: { ...platform, reviewed: false } })
    );
  });

  it("extracts and canonicalizes valid IPv4, IPv6, and mapped IPv4 when Cloudflare IP is available", () => {
    for (const [raw, canonical] of [
      ["198.51.100.1", "198.51.100.1"],
      ["2001:0DB8:0:0:0:0:0:1", "2001:db8::1"],
      ["2001:db8::1", "2001:db8::1"],
      ["::ffff:198.51.100.1", "198.51.100.1"],
      ["::ffff:c633:6401", "198.51.100.1"],
    ] as const) {
      assert.equal(
        trustedIp(request({ "cf-connecting-ip": raw }), config),
        canonical
      );
    }
  });

  it("fails closed when Cloudflare IP is not available or empty", () => {
    // Missing header
    assert.throws(
      () => trustedIp(new NextRequest("https://unit-testing.invalid/api/v1/auth/login", {
        method: "POST",
        headers: { "cf-ray": "8f1234567890abcd-SIN" },
      }), config),
      /Invalid IP/
    );

    // Empty or whitespace strings
    for (const raw of ["", "   ", "\t"]) {
      assert.throws(
        () => trustedIp(request({ "cf-connecting-ip": raw }), config),
        /Invalid IP/
      );
    }
  });

  it("rejects client-spoofed, malformed, or ambiguous IP formats without fallback", () => {
    for (const raw of [
      "unknown",
      "localhost",
      "198.51.100.1, 203.0.113.1",
      "198.51.100.1:443",
      "[2001:db8::1]",
      "198.051.100.1",
      "999.1.2.3",
      "fe80::1%eth0",
      "2001:::1",
    ]) {
      assert.throws(
        () =>
          trustedIp(
            request({
              "cf-connecting-ip": raw,
              "x-forwarded-for": "198.51.100.1",
              "x-real-ip": "198.51.100.1",
              "x-pinjam-client-ip": "198.51.100.1",
            }),
            config
          ),
        /Invalid IP/
      );
    }
  });

  it("ignores spoofed alternate headers and uses only cf-connecting-ip", async () => {
    const keys: string[] = [];
    for (const fake of ["192.0.2.1", "192.0.2.2"]) {
      const response = await rateLimitedProxy(
        request({
          "cf-connecting-ip": "198.51.100.1",
          "x-forwarded-for": fake,
          "x-real-ip": fake,
          "x-pinjam-client-ip": fake,
          "x-client-ip": fake,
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
    assert.equal(keys[0], keys[1]);
    assert.equal(keys[0], subjectHash(config, "ip", "198.51.100.1"));
  });

  it("never falls back to x-forwarded-for or x-real-ip when cf-connecting-ip is missing", () => {
    assert.throws(
      () =>
        trustedIp(
          request({
            "x-forwarded-for": "198.51.100.1",
            "x-real-ip": "198.51.100.1",
          }),
          config
        ),
      /Invalid IP/
    );
  });

  it("rejects requests not originating from Cloudflare (missing or empty cf-ray)", () => {
    const invalidHeaders: Record<string, string>[] = [
      { "cf-connecting-ip": "198.51.100.1" },
      { "cf-connecting-ip": "198.51.100.1", "cf-ray": "" },
      { "cf-connecting-ip": "198.51.100.1", "cf-ray": "   " },
    ];
    for (const headers of invalidHeaders) {
      const req = new NextRequest("https://unit-testing.invalid/api/v1/auth/login", {
        method: "POST",
        headers,
      });
      assert.throws(
        () => trustedIp(req, config),
        /Reviewed Cloudflare ingress required/
      );
    }
  });

  it("rejects non-production environments and worker name mismatches", () => {
    for (const change of [
      { nodeEnv: "development" },
      { nodeEnv: "test" },
      { nodeEnv: undefined },
      { expectedWorkerName: "pinjam-prod", workerName: "pinjam-dev" },
      { expectedWorkerName: "pinjam-worker", workerName: undefined },
    ]) {
      assert.throws(
        () =>
          trustedIp(request({ "cf-connecting-ip": "198.51.100.1" }), {
            ...config,
            cloudflareIngress: { ...platform, ...change },
          }),
        /Reviewed Cloudflare ingress required/
      );
    }

    // Matching worker name succeeds
    assert.equal(
      trustedIp(request({ "cf-connecting-ip": "198.51.100.1" }), {
        ...config,
        cloudflareIngress: { ...platform, expectedWorkerName: "pinjam-prod", workerName: "pinjam-prod" },
      }),
      "198.51.100.1"
    );

    // Omitted expectedWorkerName succeeds when reviewed and production
    assert.equal(
      trustedIp(request({ "cf-connecting-ip": "198.51.100.1" }), {
        ...config,
        cloudflareIngress: { ...platform, expectedWorkerName: undefined, workerName: undefined },
      }),
      "198.51.100.1"
    );
  });

  it("validates HMAC secret requirements (missing or short secret throws, valid succeeds)", () => {
    const validSecret = "a".repeat(32);
    const shortSecret = "a".repeat(31);

    // Valid secret produces subjectHash
    const hmacConfig = { ...config, subjectSecret: validSecret };
    const hash = subjectHash(hmacConfig, "ip", "198.51.100.1");
    assert.equal(typeof hash, "string");
    assert.equal(hash.length, 64); // SHA-256 hex length

    // Secret too short throws
    assert.throws(
      () => subjectHash({ ...config, subjectSecret: shortSecret }, "ip", "198.51.100.1"),
      /Rate limiter configuration required/
    );

    // Empty secret throws
    assert.throws(
      () => subjectHash({ ...config, subjectSecret: "" }, "ip", "198.51.100.1"),
      /Rate limiter configuration required/
    );

    // Stable & deterministic
    assert.equal(hash, subjectHash(hmacConfig, "ip", "198.51.100.1"));

    // Different secret produces different hash
    assert.notEqual(
      hash,
      subjectHash({ ...config, subjectSecret: "b".repeat(32) }, "ip", "198.51.100.1")
    );

    // Different IP produces different hash
    assert.notEqual(hash, subjectHash(hmacConfig, "ip", "198.51.100.2"));
  });

  it("retains 429 with Retry-After and 503 fail-closed behavior in rateLimitedProxy", async () => {
    const req = () => request({ "cf-connecting-ip": "198.51.100.1" }, "/auth/login");

    // 429 when quota exceeded
    const quota = await rateLimitedProxy(
      req(),
      dependencies({ store: { consume: async () => ({ allowed: false, retry_after: 60 }) } })
    );
    assert.equal(quota.status, 429);
    assert.equal(quota.headers.get("Retry-After"), "60");

    // 503 when Cloudflare ingress is not reviewed
    let storeCalled = 0;
    const unavailable = await rateLimitedProxy(
      req(),
      dependencies({
        config: { ...config, cloudflareIngress: { ...platform, reviewed: false } },
        store: {
          consume: async () => {
            storeCalled++;
            return { allowed: true, retry_after: 0 };
          },
        },
      })
    );
    assert.equal(unavailable.status, 503);
    assert.equal(storeCalled, 0);

    // 503 when HMAC secret is too short
    const shortSecretResponse = await rateLimitedProxy(
      req(),
      dependencies({
        config: { ...config, subjectSecret: "too-short-secret" },
      })
    );
    assert.equal(shortSecretResponse.status, 503);
  });

  it("preserves verified user and authorized worker identities independent of Cloudflare IP adapter", async () => {
    const keys: string[] = [];
    const deps = dependencies({
      config: { ...config, cloudflareIngress: { ...platform, reviewed: false } },
      store: {
        consume: async (_scopes, key) => {
          keys.push(key);
          return { allowed: true, retry_after: 0 };
        },
      },
    });

    // Authenticated user request succeeds even when IP ingress review is false
    assert.equal(
      (await rateLimitedProxy(request({ "cf-connecting-ip": "spoofed" }, "/bookings"), deps)).status,
      200
    );
    assert.equal(keys[0], subjectHash(config, "user", uid));

    // Authorized cron worker succeeds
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
  });

  it("reads configuration accurately from environment variables for Cloudflare", () => {
    const values: Record<string, string> = {
      NEXT_PUBLIC_SUPABASE_URL: "https://unit-project.invalid",
      PINJAM_RATE_LIMIT_HMAC_SECRET: "env-hmac-secret-for-cloudflare-testing-32b",
      PINJAM_RATE_LIMIT_IP_SOURCE: "cloudflare",
      PINJAM_RATE_LIMIT_CLOUDFLARE_INGRESS_VERIFIED: "true",
      PINJAM_RATE_LIMIT_CLOUDFLARE_WORKER_NAME: "pinjam-worker",
      CLOUDFLARE_WORKER_NAME: "pinjam-worker",
      NODE_ENV: "production",
    };

    const previous = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
    try {
      Object.assign(process.env, values);
      const conf = rateConfig();
      assert.equal(conf.ipSource, "cloudflare");
      assert.equal(conf.cloudflareIngress?.reviewed, true);
      assert.equal(conf.cloudflareIngress?.nodeEnv, "production");
      assert.equal(conf.cloudflareIngress?.expectedWorkerName, "pinjam-worker");
      assert.equal(conf.cloudflareIngress?.workerName, "pinjam-worker");

      assert.equal(
        trustedIp(request({ "cf-connecting-ip": "198.51.100.1" }), conf),
        "198.51.100.1"
      );

      // Case-sensitive review flag
      process.env.PINJAM_RATE_LIMIT_CLOUDFLARE_INGRESS_VERIFIED = "TRUE";
      assert.throws(() => trustedIp(request({ "cf-connecting-ip": "198.51.100.1" }), rateConfig()));
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
