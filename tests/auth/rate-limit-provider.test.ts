import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signInWithEmailPassword, type AuthClientLike } from "@/lib/auth/session";
import type { AuthUserRepository } from "@/lib/auth/types";
import { AuthError, toSafeAuthErrorResponse } from "@/lib/auth/errors";
const unused = async () => {
  throw Error("A rejected login must not query or modify public.users");
};
const userRepository: AuthUserRepository = {
  findByAuthProviderUserId: unused,
  linkUnlinkedUserByEmail: unused,
  updateEmail: unused,
  findActiveKomtingAssignment: unused,
};
function auth(status: number): AuthClientLike {
  return {
    auth: {
      getUser: async () => {
        throw Error("No session lookup needed");
      },
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: "provider-private-diagnostic", status },
      }),
      signOut: async () => {
        throw Error("A denied login must not trigger a logout request");
      },
    },
  };
}
describe("existing Supabase Auth rate-limit propagation", () => {
  it("preserves provider429 in the API error envelope without leaking provider details", async () => {
    let calls = 0;
    const client = auth(429);
    const signIn = client.auth.signInWithPassword;
    client.auth.signInWithPassword = async (c) => {
      calls++;
      return signIn(c);
    };
    try {
      await signInWithEmailPassword(
        { email: "test@example.test", password: "synthetic-offline-value" },
        { createServerClient: async () => client, userRepository }
      );
      assert.fail("Expected provider quota rejection");
    } catch (e) {
      assert.ok(e instanceof AuthError);
      assert.equal(e.status, 429);
      assert.equal(e.code, "RATE_LIMITED");
      const response = toSafeAuthErrorResponse(e, "req_offline_rate");
      assert.equal(response.status, 429);
      const body = await response.json();
      assert.equal(body.error.code, "RATE_LIMITED");
      assert.equal(body.meta.request_id, "req_offline_rate");
      assert.ok(!body.error.message.includes("provider-private"));
      // The SDK does not supply a retry delay here; no arbitrary Retry-After is invented.
      assert.equal(response.headers.get("Retry-After"), null);
    }
    assert.equal(calls, 1);
  });
  it("retains the existing invalid-credentials behavior", async () => {
    await assert.rejects(
      () =>
        signInWithEmailPassword(
          { email: "test@example.test", password: "synthetic-offline-value" },
          { createServerClient: async () => auth(400), userRepository }
        ),
      (e: unknown) => e instanceof AuthError && e.status === 401 && e.code === "AUTH_REQUIRED"
    );
  });
});
