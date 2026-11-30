// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/rate-limit/gateway", () => ({ rateLimitedProxy: vi.fn() }));

import { logLoginIngressProbe } from "../ingress-probe";
import { rateLimitedProxy } from "../gateway";
import { proxy } from "@/proxy";

function request(ip = "198.51.100.7", path = "/login", method = "GET") {
  return new NextRequest(`https://unit.invalid${path}`, {
    method,
    headers: {
      "cf-connecting-ip": ip,
      "cf-ray": "unit-ray-value",
      authorization: "Bearer unit-private-value",
      cookie: "session=unit-cookie-value",
    },
  });
}

describe("temporary login ingress diagnostics", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PINJAM_RATE_LIMIT_CLOUDFLARE_WORKER_NAME", "pinjam");
    vi.stubEnv("CLOUDFLARE_WORKER_NAME", "pinjam");
    vi.stubEnv("PINJAM_RATE_LIMIT_CLOUDFLARE_INGRESS_VERIFIED", "false");
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it.each(["198.51.100.7", "2001:db8::7", "::ffff:192.0.2.7"])("validates %s without logging its value", (ip) => {
    logLoginIngressProbe(request(ip, "/login?private=unit-query-value"));
    expect(console.info).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      event: "ingress_probe", cf_ray_present: true, client_ip_present: true,
      client_ip_valid: true, production_mode: true, worker_name_matches: true,
    }));
  });

  it.each(["", "  ", "invalid-private-value", "198.51.100.7, 198.51.100.8"])("handles missing or invalid IP safely: %s", (ip) => {
    logLoginIngressProbe(request(ip));
    const event = JSON.parse(vi.mocked(console.info).mock.calls[0]![0]);
    expect(event.client_ip_present).toBe(Boolean(ip.trim()));
    expect(event.client_ip_valid).toBe(false);
    expect(Object.keys(event).sort()).toEqual([
      "event", "cf_ray_present", "client_ip_present", "client_ip_valid", "production_mode", "worker_name_matches",
    ].sort());
    expect(Object.entries(event).filter(([key]) => key !== "event").every(([, value]) => typeof value === "boolean")).toBe(true);
  });

  it("reports absent headers and configuration without claiming trust", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CLOUDFLARE_WORKER_NAME", "different-worker");
    logLoginIngressProbe(new Request("https://unit.invalid/login"));
    expect(console.info).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      event: "ingress_probe", cf_ray_present: false, client_ip_present: false,
      client_ip_valid: false, production_mode: false, worker_name_matches: false,
    }));
  });

  it("does not consider missing worker names a match", () => {
    vi.stubEnv("PINJAM_RATE_LIMIT_CLOUDFLARE_WORKER_NAME", "");
    vi.stubEnv("CLOUDFLARE_WORKER_NAME", "");
    logLoginIngressProbe(request());
    expect(JSON.parse(vi.mocked(console.info).mock.calls[0]![0]).worker_name_matches).toBe(false);
  });

  it.each([["POST", "/login"], ["GET", "/"], ["GET", "/api/v1/auth/login"], ["GET", "/login/nested"]])("skips %s %s", (method, path) => {
    logLoginIngressProbe(request("198.51.100.7", path, method));
    expect(console.info).not.toHaveBeenCalled();
  });

  it("preserves the existing proxy response and request even when logging fails", async () => {
    vi.mocked(console.info).mockImplementation(() => { throw Error("unit-log-failure"); });
    const req = request();
    const response = new Response("unit-existing-response", { status: 202 });
    vi.mocked(rateLimitedProxy).mockResolvedValue(response as Awaited<ReturnType<typeof rateLimitedProxy>>);
    expect(await proxy(req)).toBe(response);
    expect(rateLimitedProxy).toHaveBeenCalledExactlyOnceWith(req);
    expect(process.env.PINJAM_RATE_LIMIT_CLOUDFLARE_INGRESS_VERIFIED).toBe("false");
  });
});
