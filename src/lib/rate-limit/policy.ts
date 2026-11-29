export type RateScope =
  | "login"
  | "onboarding"
  | "registration_upload"
  | "sensitive_mutation"
  | "qr"
  | "staff_email"
  | "worker";
export interface RatePlan {
  kind: "ip" | "user" | "worker";
  scopes: RateScope[];
  path: string;
}
const workers = new Set([
  "booking-expiry",
  "booking-midnight",
  "booking-pickup-reminders",
  "loan-overdue-reminders",
  "email-outbox",
]);
/** Classify the normalized API path, never resource IDs, query strings or caller headers. */
export function ratePlan(url: string, method: string): RatePlan | null {
  const raw = new URL(url).pathname;
  if (/%2f|%5c|\\/i.test(raw)) throw Error("Invalid API path");
  const path = decodeURIComponent(raw)
    .replace(/\/{2,}/g, "/")
    .replace(/\/$/, "");
  if (!path.startsWith("/api/v1/") || method === "OPTIONS") return null;
  const p = path.slice("/api/v1".length),
    mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  if (p === "/auth/login" && method === "POST") return { kind: "ip", scopes: ["login"], path };
  if (/^\/staff-onboarding\/(accept|complete|status)$/.test(p))
    return { kind: "ip", scopes: ["onboarding"], path };
  if (p === "/auth/logout") return null; // preserve the ability to end a session
  if (p.startsWith("/cron/") && workers.has(p.slice(6)) && method === "POST")
    return { kind: "worker", scopes: ["worker"], path };
  if (
    (p === "/staff/qr/validate" && method === "POST") ||
    (/^\/komting\/bookings\/[^/]+\/qr$/.test(p) && ["GET", "HEAD"].includes(method)) ||
    (/^\/admin\/bookings\/[^/]+\/late-pickup\/preview$/.test(p) && method === "POST")
  )
    return { kind: "user", scopes: ["qr"], path };
  if (!mutating) return null;
  const scopes: RateScope[] = ["sensitive_mutation"];
  // These are upload-capable endpoint families; changing Content-Type cannot
  // bypass the upload budget. The original route still validates the body.
  if (
    p === "/komting/applications" ||
    /^\/komting\/registration\/(profile|application)$/.test(p) ||
    /^\/staff\/loans\/[^/]+\/return$/.test(p)
  )
    scopes.push("registration_upload");
  if (p === "/admin/staff/provisioning" || /^\/admin\/staff\/provisioning\/[^/]+\/retry$/.test(p))
    scopes.push("staff_email");
  return { kind: "user", scopes, path };
}
