import "server-only";
import { canonicalIp } from "./ip";

export interface VercelIngressConfig {
  /** Operator attestation after reviewing actual DNS/proxy/origin paths. Not a request signature. */
  reviewed: boolean;
  expectedProjectId?: string;
  vercel?: string;
  nodeEnv?: string;
  environment?: string;
  projectId?: string;
  deploymentId?: string;
}

/**
 * Trust boundary: a reviewed Vercel deployment whose ingress overwrites XFF.
 * https://vercel.com/docs/headers/request-headers#x-forwarded-for
 * Neither VERCEL=1 nor a client-supplied x-vercel-* header proves that boundary.
 * These server-owned checks prevent accidental use elsewhere; remote review
 * must establish the network guarantee. Never expose a raw origin bypass.
 */
export function vercelIngressIp(request: Request, config?: VercelIngressConfig): string {
  if (
    !config?.reviewed ||
    !config.expectedProjectId?.trim() ||
    config.vercel !== "1" ||
    config.nodeEnv !== "production" ||
    !["preview", "production"].includes(config.environment ?? "") ||
    config.projectId !== config.expectedProjectId ||
    !config.deploymentId?.trim()
  )
    throw Error("Reviewed Vercel ingress required");

  // Only this platform-owned field. No leftmost/rightmost list heuristics,
  // x-real-ip, x-vercel-*, Forwarded, Host, or signed-mode fallback.
  return canonicalIp(request.headers.get("x-forwarded-for") ?? "");
}
