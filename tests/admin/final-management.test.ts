import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthError } from "@/lib/auth/errors";
import {
  getServerSessionContext,
  signInWithEmailPassword,
  type SessionDependencies,
} from "@/lib/auth/session";
import { requireStaffOrAdmin } from "@/lib/auth/guards";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { managementRequest } from "@/lib/admin/management-http";
import {
  createStaffAccountRepository,
  manageStaff,
  type StaffAccountRepository,
} from "@/lib/staff/staff-account-service";
import {
  createCatalogRepository,
  listCatalog,
  manageCatalog,
  parseCatalogQuery,
  type CatalogRepository,
} from "@/lib/admin/catalog-service";
import {
  createSupabaseKomtingWorkflowRepository,
  submitKomtingApplication,
  type KomtingWorkflowRepository,
} from "@/lib/komting/komting-service";
import { renderEmail } from "@/lib/email/templates";
const id = "11111111-1111-4111-8111-111111111111",
  target = "22222222-2222-4222-8222-222222222222",
  authId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function context(
  role: "ADMIN" | "STAFF" | "KOMTING" = "ADMIN",
  status: "ACTIVE" | "INACTIVE" = "ACTIVE",
  generation = 0
): AuthenticatedUserContext {
  const row = {
    id,
    auth_provider_user_id: authId,
    email: "local@offline.invalid",
    full_name: "Local",
    role,
    account_status: status,
    staff_access_generation: generation,
    created_at: "2026-11-29T00:00Z",
    updated_at: "2026-11-29T00:00Z",
  };
  return {
    authUserId: authId,
    rawUser: row,
    user: { ...row, komting_assignment: null },
    komtingAssignment: null,
  };
}
function session(
  ctx: AuthenticatedUserContext | null,
  amr: unknown = [{ method: "password", timestamp: 200 }],
  claimsSub = authId
): SessionDependencies {
  const auth = {
    getUser: async () => ({
      data: { user: ctx ? { id: authId, email: ctx.user.email } : null },
      error: null,
    }),
    getClaims: async () => ({
      data: { claims: { sub: claimsSub, amr, iat: 9999999 } },
      error: null,
    }),
    signInWithPassword: async () => ({
      data: {
        user: ctx ? { id: authId, email: ctx.user.email } : null,
        session: { expires_at: 9999999 },
      },
      error: null,
    }),
    signOut: async () => ({ error: null }),
  };
  return {
    createBearerClient: () => ({ auth }),
    createServerClient: async () => ({ auth }),
    userRepository: {
      findByAuthProviderUserId: async () => ctx?.rawUser ?? null,
      linkUnlinkedUserByEmail: async () => null,
      updateEmail: async () => null,
      findActiveKomtingAssignment: async () => null,
      staffSession: async (_u, _a, at) => at >= 150,
    },
  };
}
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000/api/v1/admin/staff/${target}`, {
    method: "PATCH",
    headers: {
      authorization: "Bearer offline-test",
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
describe("STAFF account management", () => {
  it("requires ACTIVE ADMIN before repository mutation", async () => {
    for (const ctx of [null, context("STAFF"), context("KOMTING"), context("ADMIN", "INACTIVE")]) {
      let calls = 0;
      const response = await managementRequest(
        request({ full_name: "Valid Name", expected_value: "Old" }),
        (c, b, r) =>
          manageStaff(c, target, "rename", b, "test_key_01", r, {
            mutate: async () => {
              calls++;
              return {};
            },
          }),
        { sessionDeps: session(ctx) }
      );
      assert.equal(response.status, ctx ? 403 : 401);
      assert.equal(calls, 0);
    }
  });
  it("allows name only, normalizes value, and sends actor from server context", async () => {
    const repository: StaffAccountRepository = {
      mutate: async (uid, actor, action, data, key) => {
        assert.equal(uid, target);
        assert.equal(actor, id);
        assert.equal(action, "rename");
        assert.deepEqual(data, { full_name: "Staff Name", expected_value: "Old" });
        assert.equal(key, "test_key_01");
        return { ok: true };
      },
    };
    assert.deepEqual(
      await manageStaff(
        context(),
        target,
        "rename",
        { full_name: " Staff Name ", expected_value: "Old" },
        "test_key_01",
        "req_test",
        repository
      ),
      { ok: true }
    );
  });
  it("rejects role/email/password/status and invalid names without writes", async () => {
    for (const body of [
      { full_name: "Name", expected_value: "Old", role: "ADMIN" },
      { full_name: "Name", expected_value: "Old", email: "other@offline.invalid" },
      { full_name: "x", expected_value: "Old" },
      { full_name: "Name\nInjected", expected_value: "Old" },
      { full_name: "Name" },
    ])
      await assert.rejects(
        () => manageStaff(context(), target, "rename", body, "test_key_01", "req_test"),
        { code: "INVALID_REQUEST" }
      );
  });
  it("requires explicit confirmation/reason for status transitions and key", async () => {
    for (const body of [
      { reason: "Valid reason for status" },
      { reason: "short", confirmed: true },
      { reason: "Valid reason for status", confirmed: false },
      { reason: "Valid reason for status", confirmed: true, password: "forbidden" },
    ])
      await assert.rejects(
        () => manageStaff(context(), target, "activate", body, "test_key_01", "req_test"),
        { code: "INVALID_REQUEST" }
      );
    await assert.rejects(() =>
      manageStaff(
        context(),
        target,
        "deactivate",
        { reason: "Valid reason for status", confirmed: true },
        null,
        "req_test"
      )
    );
  });
  it("denies cross-origin, cookie-without-origin and oversize JSON", async () => {
    const deps = { sessionDeps: session(context()) };
    const cross = request({}, { origin: "https://untrusted.invalid" });
    const cookie = request({}, { cookie: "offline=session" });
    cookie.headers.delete("authorization");
    for (const req of [cross, cookie])
      assert.equal((await managementRequest(req, async () => ({}), deps)).status, 403);
    assert.equal(
      (await managementRequest(request({ data: "x".repeat(9000) }), async () => ({}), deps)).status,
      400
    );
  });
});
describe("STAFF reactivation session proof", () => {
  it("rejects old password AMR even if JWT iat was freshly refreshed", async () => {
    const r = await getServerSessionContext(
      request({}),
      session(context("STAFF", "ACTIVE", 2), [
        { method: "password", timestamp: 100 },
        { method: "token_refresh", timestamp: 9999999 },
      ])
    );
    assert.equal(r.authenticated, false);
  });
  it("accepts a fresh verified password login for bearer and SSR", async () => {
    const deps = session(context("STAFF", "ACTIVE", 2));
    assert.equal((await getServerSessionContext(request({}), deps)).authenticated, true);
    assert.equal((await getServerSessionContext(undefined, deps)).authenticated, true);
    assert.equal(
      (
        await signInWithEmailPassword(
          { email: "local@offline.invalid", password: "offline-only" },
          deps
        )
      ).user.role,
      "STAFF"
    );
  });
  it("fails closed on missing/malformed claims or mismatched subject", async () => {
    for (const amr of [
      null,
      [],
      ["password"],
      [{ method: "token_refresh", timestamp: 200 }],
      [{ method: "password", timestamp: "200" }],
      [{ method: "password", timestamp: -1 }],
    ])
      assert.equal(
        (await getServerSessionContext(request({}), session(context("STAFF", "ACTIVE", 2), amr)))
          .authenticated,
        false
      );
    assert.equal(
      (
        await getServerSessionContext(
          request({}),
          session(
            context("STAFF", "ACTIVE", 2),
            [{ method: "password", timestamp: 200 }],
            "wrong-subject"
          )
        )
      ).authenticated,
      false
    );
  });
  it("inactive STAFF denied while ADMIN/KOMTING and legacy STAFF remain compatible", async () => {
    await assert.rejects(
      () => requireStaffOrAdmin(request({}), session(context("STAFF", "INACTIVE", 1))),
      { code: "ACCOUNT_NOT_ACTIVE" }
    );
    for (const role of ["ADMIN", "KOMTING", "STAFF"] as const)
      assert.equal(
        (await getServerSessionContext(request({}), session(context(role), []))).authenticated,
        true
      );
  });
  it("login failure after session proof clears session without exposing provider error", async () => {
    let outs = 0;
    const deps = session(context("STAFF", "ACTIVE", 2), [{ method: "password", timestamp: 100 }]);
    const client = await deps.createServerClient!();
    client.auth.signOut = async () => {
      outs++;
      return { error: null };
    };
    deps.createServerClient = async () => client;
    await assert.rejects(
      () =>
        signInWithEmailPassword({ email: "local@offline.invalid", password: "offline-only" }, deps),
      { code: "AUTH_REQUIRED" }
    );
    assert.equal(outs, 1);
  });
});
describe("independent catalogs", () => {
  it("validates exact query, pagination, sorts and status", () => {
    for (const query of [
      "status=PENDING",
      "page=0",
      "page=01",
      "page=1&page=2",
      "sort_by=role",
      "sort_order=ASC",
      "unexpected=1",
    ])
      assert.throws(() => parseCatalogQuery("classes", "http://localhost?" + query), AuthError);
    assert.equal(
      parseCatalogQuery("academic-periods", "http://localhost?status=ACTIVE&search=Ganjil").search,
      "Ganjil"
    );
  });
  it("validates real calendar dates and rejects required period/class relation or rollover", async () => {
    const base = {
      code: "2026_GANJIL",
      label: "Semester Ganjil",
      starts_on: "2026-08-01",
      ends_on: "2027-01-31",
      status: "ACTIVE",
    };
    for (const body of [
      { ...base, starts_on: "2026-02-30" },
      { ...base, starts_on: "0000-01-01" },
      { ...base, ends_on: "2026-01-01" },
      { ...base, rollover: true },
      { ...base, class_id: target },
      { ...base, code: "invalid code" },
    ])
      await assert.rejects(
        () => manageCatalog(context(), "academic-periods", null, body, "test_key_01", "req_test"),
        { code: "INVALID_REQUEST" }
      );
    await assert.rejects(
      () =>
        manageCatalog(
          context(),
          "classes",
          null,
          { name: "IF-01", status: "ACTIVE", period_id: target },
          "test_key_01",
          "req_test"
        ),
      { code: "INVALID_REQUEST" }
    );
  });
  it("normalizes catalog input, requires CAS on edits and server actor", async () => {
    const repo: CatalogRepository = {
      list: async () => ({ items: [], total: 0 }),
      mutate: async (kind, uid, actor, data) => {
        assert.equal(kind, "academic-periods");
        assert.equal(uid, null);
        assert.equal(actor, id);
        assert.equal((data as { code: string }).code, "2026_GANJIL");
        return { ok: true };
      },
    };
    await manageCatalog(
      context(),
      "academic-periods",
      null,
      {
        code: "2026_ganjil",
        label: "Semester Ganjil",
        starts_on: "2026-08-01",
        ends_on: "2027-01-31",
        status: "ACTIVE",
      },
      "test_key_01",
      "req_test",
      repo
    );
    await assert.rejects(
      () =>
        manageCatalog(
          context(),
          "classes",
          target,
          { name: "IF-01", status: "INACTIVE" },
          "test_key_01",
          "req_test"
        ),
      { code: "INVALID_REQUEST" }
    );
  });
});

describe("existing outbox submission acknowledgement", () => {
  it("renders submitted application without implying approval, escapes HTML", () => {
    const r = renderEmail("KOMTING_APPLICATION_SUBMITTED", {
      application_id: target,
      class_name: "<script>bad</script>",
    });
    assert.match(r.text, /menunggu pemeriksaan ADMIN/);
    assert.ok(!r.html.includes("<script>"));
    assert.ok(r.html.includes("&lt;script&gt;"));
  });
});

describe("management RPC repositories fail closed", () => {
  it("maps unavailable RPC without REST fallback, keeping exact server arguments", async () => {
    let calls = 0;
    const client = {
      rpc: (name: string, args: Record<string, unknown>) => {
        calls++;
        assert.equal(name, "rpc_admin_manage_staff");
        assert.equal(args.p_actor, id);
        assert.equal(args.p_user, target);
        return { abortSignal: async () => ({ data: null, error: { code: "PGRST202" } }) };
      },
      from: () => {
        throw Error("REST fallback forbidden");
      },
    };
    const repo = createStaffAccountRepository(
      client as unknown as Parameters<typeof createStaffAccountRepository>[0]
    );
    await assert.rejects(
      () =>
        repo.mutate(
          target,
          id,
          "rename",
          { full_name: "New", expected_value: "Old" },
          "test_key_01",
          "req_test"
        ),
      { status: 503, code: "TRANSACTION_SERVICE_UNAVAILABLE" }
    );
    assert.equal(calls, 1);
  });
  it("maps catalog conflicts and redacts internal error detail", async () => {
    const client = {
      rpc: () => ({
        abortSignal: async () => ({
          data: null,
          error: { message: "PINJAM_MANAGEMENT:CLASS_IN_USE internal-private-detail" },
        }),
      }),
    };
    const repo = createCatalogRepository(
      client as unknown as Parameters<typeof createCatalogRepository>[0]
    );
    await assert.rejects(
      () =>
        repo.mutate(
          "classes",
          target,
          id,
          { name: "IF-01", status: "INACTIVE" },
          "test_key_01",
          "req"
        ),
      (e: unknown) =>
        e instanceof AuthError &&
        e.status === 409 &&
        e.code === "CLASS_IN_USE" &&
        !e.message.includes("internal-private")
    );
  });
  it("restricts catalog list to ACTIVE ADMIN and exposes standard pagination", async () => {
    let reads = 0;
    const repo: CatalogRepository = {
      list: async () => {
        reads++;
        return { items: [], total: 21 };
      },
      mutate: async () => ({}),
    };
    await assert.rejects(() => listCatalog(context("STAFF"), "classes", "http://localhost", repo), {
      code: "FORBIDDEN",
    });
    assert.equal(reads, 0);
    const r = await listCatalog(context(), "classes", "http://localhost?page=2&page_size=20", repo);
    assert.deepEqual(r.pagination, { page: 2, page_size: 20, total_items: 21, total_pages: 2 });
  });
});

describe("class catalog submission integration", () => {
  it("rejects inactive/unknown class before upload or application mutation", async () => {
    const form = new FormData();
    form.set("full_name", "Local");
    form.set("email", "local@offline.invalid");
    form.set("student_id", "LOCAL-STUDENT");
    form.set("class_name", "IF-INACTIVE");
    form.set("identity_photo", new File(["offline"], "photo.png", { type: "image/png" }));
    let uploads = 0,
      writes = 0;
    const repository = {
      hasActiveAssignmentForUser: async () => false,
      hasActiveApplicationForUser: async () => false,
      isActiveClass: async (name: string) => {
        assert.equal(name, "IF-INACTIVE");
        return false;
      },
      createApplication: async () => {
        writes++;
        throw Error("Must not write");
      },
    } as unknown as KomtingWorkflowRepository;
    await assert.rejects(
      () =>
        submitKomtingApplication(context("KOMTING"), form, "req_test", {
          repository,
          storage: {
            uploadIdentityPhoto: async () => {
              uploads++;
              return { storageKey: "offline" };
            },
            deleteIdentityPhoto: async () => {},
            createSignedPhotoUrl: async () => null,
          },
        }),
      { code: "CLASS_NOT_ACTIVE", status: 422 }
    );
    assert.equal(uploads, 0);
    assert.equal(writes, 0);
  });
});

describe("atomic submission repository", () => {
  it("calls one RPC, never REST audit/outbox writes, and derives actor from server arguments", async () => {
    let calls = 0;
    const client = {
      rpc: (name: string, args: Record<string, string>) => {
        calls++;
        assert.equal(name, "rpc_komting_submit_application");
        assert.equal(args.p_user, id);
        assert.ok(!("recipient" in args));
        return {
          abortSignal: async () => ({
            data: { id: target, status: "PENDING_VERIFICATION" },
            error: null,
          }),
        };
      },
      from: () => {
        throw Error("REST DML forbidden");
      },
    };
    const repo = createSupabaseKomtingWorkflowRepository(
      client as unknown as Parameters<typeof createSupabaseKomtingWorkflowRepository>[0]
    );
    const r = await repo.createApplication({
      userId: id,
      recipientEmail: "not-trusted@offline.invalid",
      studentId: "LOCAL",
      className: "IF-01",
      identityPhotoStorageKey: "applications/offline/photo.png",
      applicationType: "NEW",
      requestId: "req",
    });
    assert.equal(r.id, target);
    assert.equal(calls, 1);
  });
  it("fails unavailable RPC without fallback and distinguishes unknown transport outcome", async () => {
    for (const [error, code] of [
      [{ code: "PGRST202", message: "Private server detail" }, "TRANSACTION_SERVICE_UNAVAILABLE"],
      [{ code: "", message: "Private transport detail" }, "TRANSACTION_OUTCOME_UNKNOWN"],
    ] as const) {
      const repo = createSupabaseKomtingWorkflowRepository({
        rpc: () => ({ abortSignal: async () => ({ data: null, error }) }),
        from: () => {
          throw Error("Forbidden fallback");
        },
      } as unknown as Parameters<typeof createSupabaseKomtingWorkflowRepository>[0]);
      await assert.rejects(
        () =>
          repo.createApplication({
            userId: id,
            recipientEmail: "local@offline.invalid",
            studentId: "LOCAL",
            className: "IF-01",
            identityPhotoStorageKey: "applications/offline/photo.png",
            applicationType: "NEW",
            requestId: "req",
          }),
        (e: unknown) => e instanceof AuthError && e.code === code && !e.message.includes("Private")
      );
    }
  });
});

describe("submission uncertain commit recovery", () => {
  it("preserves private upload on unknown transaction outcome for read-only diagnosis", async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({
      full_name: "Local",
      email: "local@offline.invalid",
      student_id: "LOCAL",
      class_name: "IF-01",
    }))
      form.set(k, v);
    form.set("identity_photo", new File(["offline"], "photo.png", { type: "image/png" }));
    let deletes = 0;
    const repository = {
      hasActiveAssignmentForUser: async () => false,
      hasActiveApplicationForUser: async () => false,
      isActiveClass: async () => true,
      hasActiveAssignmentForClass: async () => false,
      createApplication: async () => {
        throw new AuthError({
          status: 503,
          code: "TRANSACTION_OUTCOME_UNKNOWN",
          message: "Read-only diagnosis needed",
        });
      },
    } as unknown as KomtingWorkflowRepository;
    await assert.rejects(
      () =>
        submitKomtingApplication(context("KOMTING"), form, "req", {
          repository,
          storage: {
            uploadIdentityPhoto: async () => ({ storageKey: "private/offline/photo.png" }),
            deleteIdentityPhoto: async () => {
              deletes++;
            },
            createSignedPhotoUrl: async () => null,
          },
        }),
      { code: "TRANSACTION_OUTCOME_UNKNOWN" }
    );
    assert.equal(deletes, 0);
  });
});
