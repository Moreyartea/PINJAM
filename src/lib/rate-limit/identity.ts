import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalIp } from "./ip";
import { vercelIngressIp, type VercelIngressConfig } from "./vercel-ip";
import { cloudflareIngressIp, type CloudflareIngressConfig } from "./cloudflare-ip";

export { canonicalIp } from "./ip";
export { type VercelIngressConfig } from "./vercel-ip";
export { type CloudflareIngressConfig } from "./cloudflare-ip";

export interface RateConfig {
  namespace: string;
  subjectSecret: string;
  ipSource?: string;
  vercelIngress?: VercelIngressConfig;
  cloudflareIngress?: CloudflareIngressConfig;
  ipProxySecret?: string;
  cronSecret?: string;
}

export function rateConfig(): RateConfig {
  let namespace = "";
  try {
    namespace = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
  } catch {
    namespace = "";
  }

  const subjectSecret = process.env.PINJAM_RATE_LIMIT_HMAC_SECRET ?? "";
  if (!namespace || Buffer.byteLength(subjectSecret) < 32)
    throw Error("Rate limiter configuration required");

  return {
    namespace,
    subjectSecret,
    ipSource: process.env.PINJAM_RATE_LIMIT_IP_SOURCE,
    cloudflareIngress: {
      reviewed: process.env.PINJAM_RATE_LIMIT_CLOUDFLARE_INGRESS_VERIFIED === "true",
      nodeEnv: process.env.NODE_ENV,
      expectedWorkerName: process.env.PINJAM_RATE_LIMIT_CLOUDFLARE_WORKER_NAME,
      workerName: process.env.CLOUDFLARE_WORKER_NAME ?? process.env.WORKER_NAME,
    },
    vercelIngress: {
      reviewed: process.env.PINJAM_RATE_LIMIT_VERCEL_INGRESS_VERIFIED === "true",
      expectedProjectId: process.env.PINJAM_RATE_LIMIT_VERCEL_PROJECT_ID,
      vercel: process.env.VERCEL,
      nodeEnv: process.env.NODE_ENV,
      environment: process.env.VERCEL_ENV,
      projectId: process.env.VERCEL_PROJECT_ID,
      deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
    },
    ipProxySecret: process.env.PINJAM_RATE_LIMIT_PROXY_SECRET,
    cronSecret: process.env.CRON_SECRET,
  };
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

export function subjectHash(
  config: RateConfig,
  type: "user" | "ip" | "worker",
  identity: string
): string {
  if (Buffer.byteLength(config.subjectSecret) < 32)
    throw Error("Rate limiter configuration required");
  return createHmac("sha256", config.subjectSecret)
    .update(JSON.stringify(["pinjam-rate-v1", config.namespace, type, identity]))
    .digest("hex");
}

/** For a trusted ingress only; never expose a signing endpoint to browsers. */
export function ipSignature(
  secret: string,
  ip: string,
  timestamp: string,
  method: string,
  path: string
): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify([timestamp, canonicalIp(ip), method, path]))
    .digest("hex");
}

export function trustedIp(request: Request, config: RateConfig, now = Date.now()): string {
  if (config.ipSource === "cloudflare") return cloudflareIngressIp(request, config.cloudflareIngress);
  if (config.ipSource === "vercel") return vercelIngressIp(request, config.vercelIngress);
  // Never auto-select a source from VERCEL, CLOUDFLARE, or request headers.
  if (config.ipSource !== "signed") throw Error("Trusted IP source required");
  if (!config.ipProxySecret || Buffer.byteLength(config.ipProxySecret) < 32)
    throw Error("Trusted IP configuration required");
  const raw = request.headers.get("x-pinjam-client-ip") ?? "",
    stamp = request.headers.get("x-pinjam-ip-time") ?? "",
    signature = request.headers.get("x-pinjam-ip-signature") ?? "";
  if (
    !/^[0-9]{10}$/.test(stamp) ||
    Math.abs(now / 1000 - Number(stamp)) > 30 ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    throw Error("Trusted IP unavailable");
  const ip = canonicalIp(raw);
  if (
    !safeEqual(
      signature,
      ipSignature(config.ipProxySecret, ip, stamp, request.method, new URL(request.url).pathname)
    )
  )
    throw Error("Trusted IP unavailable");
  return ip;
}
