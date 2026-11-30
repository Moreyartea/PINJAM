import "server-only";
import { canonicalIp } from "./ip";

export interface CloudflareIngressConfig {
  /** Operator attestation after reviewing actual DNS, SSL/TLS, and Cloudflare proxying. Not a request signature. */
  reviewed: boolean;
  nodeEnv?: string;
  expectedWorkerName?: string;
  workerName?: string;
}

/**
 * Trust boundary: a reviewed Cloudflare Workers deployment whose edge sets and overwrites cf-connecting-ip.
 * https://developers.cloudflare.com/ruleset-engine/rules-language/fields/reference/cf.connecting_ip/
 *
 * Neither client-supplied headers (e.g. spoofed cf-connecting-ip or cf-ray on unproxied origins)
 * prove that boundary without server-side review and environment attestation.
 * Fail-closed: missing, empty, or unreviewed settings reject requests before rate limiting or route execution.
 */
export function cloudflareIngressIp(
  request: Request,
  config?: CloudflareIngressConfig
): string {
  if (
    !config?.reviewed ||
    config.nodeEnv !== "production" ||
    (Boolean(config.expectedWorkerName?.trim()) &&
      config.workerName !== config.expectedWorkerName)
  ) {
    throw Error("Reviewed Cloudflare ingress required");
  }

  const cfRay = request.headers.get("cf-ray");
  if (!cfRay || !cfRay.trim()) {
    throw Error("Reviewed Cloudflare ingress required");
  }

  // Only this platform-owned field. No fallback to x-forwarded-for, x-real-ip,
  // x-pinjam-client-ip, Forwarded, Host, or signed-mode fallback.
  const raw = request.headers.get("cf-connecting-ip");
  if (!raw || !raw.trim()) {
    throw Error("Invalid IP");
  }

  return canonicalIp(raw.trim());
}
