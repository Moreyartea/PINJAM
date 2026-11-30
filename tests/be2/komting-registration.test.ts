import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  registrationHandler,
  candidateContext,
  type RegistrationDeps,
} from "@/lib/komting/registration-service";
import { requireActiveKomting } from "@/lib/auth/guards";
import type { PublicUserRow } from "@/lib/supabase/database.types";
import type { KomtingWorkflowRepository } from "@/lib/komting/komting-service";

const authId = "11111111-1111-4111-8111-111111111111";
const identity = {
  id: authId,
  email: "candidate@example.test",
  email_confirmed_at: "2026-11-29T00:00Z",
};
const row: PublicUserRow = {
  id: "22222222-2222-4222-8222-222222222222",
  auth_provider_user_id: authId,
  email: identity.email,
  full_name: "Calon KOMTING",
  role: "KOMTING",
  account_status: "PENDING_VERIFICATION",
  created_at: "2026-11-29T00:00Z",
  updated_at: "2026-11-29T00:00Z",
};
function deps(overrides: Partial<RegistrationDeps> = {}): RegistrationDeps {
  return {
    bearer: () => ({
      auth: {
        getUser: async () => ({ data: { user: identity }, error: null }),
        signInWithPassword: async () => {
          throw Error("No login allowed");
        },
        signOut: async () => {
          throw Error("No logout allowed");
        },
      },
    }),
    repository: { find: async () => row, provision: async () => row },
    ...overrides,
  };
}
function request(path: string, body?: unknown, token = true, origin = "http://localhost:3000") {
  return new Request(`http://localhost:3000/api/v1/komting/registration${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer offline-token" } : {}),
      Origin: origin,
      ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  });
}
describe("verified candidate registration", () => {
  it("creates a pending profile for a new verified identity without requiring an existing profile", async () => {
    let calls = 0;
    const response = await registrationHandler(
      request("/profile", { full_name: "Calon KOMTING" }),
      "profile",
      deps({
        repository: {
          find: async () => null,
          provision: async (id, name) => {
            calls++;
            assert.equal(id, authId);
            assert.equal(name, "Calon KOMTING");
            return row;
          },
        },
      })
    );
    assert.equal(response.status, 200);
    assert.equal(calls, 1);
    assert.equal((await response.json()).data.profile.account_status, "PENDING_VERIFICATION");
    assert.equal(response.headers.get("cache-control"), "no-store");
  });
  it("rejects unverified email before provisioning", async () => {
    const d = deps();
    // Capture the original adapter to avoid recursive factory use.
    const base = deps().bearer!("").auth;
    d.bearer = () => ({
      auth: {
        ...base,
        getUser: async () => ({
          data: { user: { ...identity, email_confirmed_at: null } },
          error: null,
        }),
      },
    });
    d.repository!.provision = async () => {
      throw Error("Must not provision");
    };
    const r = await registrationHandler(
      request("/profile", { full_name: "Candidate" }),
      "profile",
      d
    );
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error.code, "EMAIL_NOT_VERIFIED");
  });
  it("rejects no authentication and cross-origin requests", async () => {
    assert.equal(
      (
        await registrationHandler(
          request("/profile", { full_name: "Candidate" }, false),
          "profile",
          deps()
        )
      ).status,
      401
    );
    assert.equal(
      (
        await registrationHandler(
          request("/profile", { full_name: "Candidate" }, true, "https://other.invalid"),
          "profile",
          deps()
        )
      ).status,
      403
    );
  });
  it("rejects role/status injection, malformed JSON and duplicate fields", async () => {
    for (const extra of [{ role: "ADMIN" }, { account_status: "ACTIVE" }, { user_id: authId }]) {
      assert.equal(
        (
          await registrationHandler(
            request("/profile", { full_name: "Candidate", ...extra }),
            "profile",
            deps()
          )
        ).status,
        400
      );
    }
    const r = new Request("http://localhost:3000/api/v1/komting/registration/profile", {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        Authorization: "Bearer test",
        "Content-Type": "application/json",
      },
      body: "{",
    });
    assert.equal((await registrationHandler(r, "profile", deps())).status, 400);
  });
  it("rejects ADMIN, STAFF, inactive, rejected, email or UUID mismatches", () => {
    for (const change of [
      { role: "ADMIN" },
      { role: "STAFF" },
      { account_status: "INACTIVE" },
      { account_status: "REJECTED" },
      { email: "other@example.test" },
      { auth_provider_user_id: "other" },
    ]) {
      assert.throws(() => candidateContext(identity, { ...row, ...change } as PublicUserRow));
    }
    assert.throws(() => candidateContext(identity, null));
  });
  it("does not loosen the existing ACTIVE KOMTING guard", async () => {
    const auth = deps().bearer!("");
    await assert.rejects(
      () =>
        requireActiveKomting(request(""), {
          createBearerClient: () => auth,
          userRepository: {
            findByAuthProviderUserId: async () => row,
            linkUnlinkedUserByEmail: async () => null,
            updateEmail: async () => null,
            findActiveKomtingAssignment: async () => null,
          },
        }),
      (e: unknown) => (e as { code: string }).code === "ACCOUNT_NOT_ACTIVE"
    );
  });
  it("accepts a valid pending candidate application, then rejects duplicate before another upload", async () => {
    let created = false,
      uploads = 0;
    const repository = {
      hasActiveAssignmentForUser: async () => false,
      hasActiveApplicationForUser: async () => created,
      hasActiveAssignmentForClass: async () => false,
      isActiveClass: async (name: string) => name === "IF-UAT",
      createApplication: async (p: { userId: string }) => {
        assert.equal(p.userId, row.id);
        created = true;
        return {
          id: "33333333-3333-4333-8333-333333333333",
          status: "PENDING_VERIFICATION",
          submitted_at: "2026-11-29T00:00Z",
        };
      },
    } as unknown as KomtingWorkflowRepository;
    const d = deps({
      workflow: {
        repository,
        storage: {
          uploadIdentityPhoto: async () => {
            uploads++;
            return { storageKey: `applications/${row.id}/test.jpg` };
          },
          deleteIdentityPhoto: async () => {},
          createSignedPhotoUrl: async () => "never-used",
        },
      },
    });
    const form = () => {
      const f = new FormData();
      for (const [k, v] of Object.entries({
        full_name: row.full_name,
        email: row.email,
        student_id: "NIM001",
        class_name: "IF-UAT",
      }))
        f.set(k, v);
      f.set(
        "identity_photo",
        new File([new Uint8Array([255, 216, 255])], "test.jpg", { type: "image/jpeg" })
      );
      return f;
    };
    assert.equal(
      (await registrationHandler(request("/application", form()), "application", d)).status,
      201
    );
    const duplicate = await registrationHandler(request("/application", form()), "application", d);
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, "APPLICATION_ALREADY_EXISTS");
    assert.equal(uploads, 1);
    assert.equal(row.account_status, "PENDING_VERIFICATION");
  });
  it("returns pending status without granting operational access", async () => {
    const workflow = {
      repository: {
        getLatestApplicationForUser: async () => null,
      } as unknown as KomtingWorkflowRepository,
    };
    const r = await registrationHandler(request(""), "status", deps({ workflow }));
    assert.equal(r.status, 200);
    assert.equal((await r.json()).data.application, null);
  });
  it("forces ACTIVE-only class filtering and rejects overriding the filter", async () => {
    const d = deps({
      catalog: {
        list: async (_kind, p) => {
          assert.equal(p.status, "ACTIVE");
          return { items: [], total: 0 };
        },
        mutate: async () => {
          throw Error("No mutation");
        },
      },
    });
    assert.equal((await registrationHandler(request("/classes"), "classes", d)).status, 200);
    assert.equal(
      (await registrationHandler(request("/classes?status=INACTIVE"), "classes", d)).status,
      400
    );
  });
});
