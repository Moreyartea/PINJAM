import type { NextRequest } from "next/server";
import { rateLimitedProxy } from "@/lib/rate-limit/gateway";
import { logLoginIngressProbe } from "@/lib/rate-limit/ingress-probe";
export async function proxy(request: NextRequest) {
  logLoginIngressProbe(request);
  return rateLimitedProxy(request);
}

export const config = {
  matcher: [
    "/api/v1/:path*",
    /*
     * Refresh SSR session cookies on non-static routes.
     * Excludes Next.js internals and common static asset extensions.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
