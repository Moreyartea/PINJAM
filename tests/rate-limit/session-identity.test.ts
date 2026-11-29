import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { updateSupabaseSessionWithIdentity } from "@/lib/supabase/middleware";
// All Auth HTTP responses are mocked; these are not live Supabase requests.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://unit-rate-auth.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "unit-only-public-key";
const uid = "11111111-1111-4111-8111-111111111111";
describe("quota identity uses the actual Auth verification result", () => {
  it("uses the user returned by Auth, never a spoofed subject/header/cookie", async (t) => {
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      calls++;
      assert.ok(String(input).endsWith("/auth/v1/user"));
      return new Response(
        JSON.stringify({ id: uid, aud: "authenticated", role: "authenticated" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    const request = new NextRequest("http://localhost:3000/api/v1/bookings", {
      headers: {
        Authorization: "Bearer unit-untrusted-token",
        "x-user-id": "forged-user",
        cookie: "forged-cookie=forged",
      },
    });
    assert.equal((await updateSupabaseSessionWithIdentity(request)).authId, uid);
    assert.equal(calls, 1);
  });
  it("retains provider quota denial instead of treating it as invalid credentials", async (t) => {
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(
          JSON.stringify({ message: "Too many requests", code: "over_request_rate_limit" }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        )
    );
    const result = await updateSupabaseSessionWithIdentity(
      new NextRequest("http://localhost:3000/api/v1/bookings", {
        headers: { Authorization: "Bearer unit-untrusted-token" },
      })
    );
    assert.equal(result.authId, null);
    assert.equal(result.authRateLimited, true);
  });
});
