import "server-only";
import { canonicalIp } from "./ip";

/** Temporary diagnostic: remove after Production ingress verification. */
export function logLoginIngressProbe(request: Request): void {
  try {
    if (request.method !== "GET" || new URL(request.url).pathname !== "/login") return;

    const rawIp = request.headers.get("cf-connecting-ip")?.trim() ?? "";
    let validIp = false;
    if (rawIp) {
      try {
        canonicalIp(rawIp);
        validIp = true;
      } catch {
        // Deliberately discard both the value and validation error.
      }
    }

    const expectedWorker = process.env.PINJAM_RATE_LIMIT_CLOUDFLARE_WORKER_NAME;
    const worker = process.env.CLOUDFLARE_WORKER_NAME ?? process.env.WORKER_NAME;
    console.info(JSON.stringify({
      event: "ingress_probe",
      cf_ray_present: Boolean(request.headers.get("cf-ray")?.trim()),
      client_ip_present: Boolean(rawIp),
      client_ip_valid: validIp,
      production_mode: process.env.NODE_ENV === "production",
      worker_name_matches: Boolean(expectedWorker?.trim()) && worker === expectedWorker,
    }));
  } catch {
    // Diagnostics must never affect the existing proxy response or authorization.
  }
}
