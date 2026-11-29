import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleGet } from "@/app/api/v1/admin/staff/handler";
import { AuthError } from "@/lib/auth/errors";
import type { SessionDependencies } from "@/lib/auth/session";
import type { PublicUserRow } from "@/lib/supabase/database.types";
import {
  createStaffManagementRepository,
  parseStaffListQuery,
  type StaffManagementRepository,
} from "@/lib/staff/staff-management-service";

const row: PublicUserRow = {
  id: "admin-1",
  auth_provider_user_id: "auth-1",
  email: "admin@example.test",
  full_name: "Admin",
  role: "ADMIN",
  account_status: "ACTIVE",
  created_at: "2026-11-28T00:00:00Z",
  updated_at: "2026-11-28T00:00:00Z",
};
function session(user: PublicUserRow | null): SessionDependencies {
  return {
    createBearerClient: () => ({
      auth: {
        getUser: async () => ({
          data: { user: user ? { id: "auth-1", email: user.email } : null },
          error: null,
        }),
        signInWithPassword: async () => {
          throw Error("No login expected");
        },
        signOut: async () => {
          throw Error("No logout expected");
        },
      },
    }),
    userRepository: {
      findByAuthProviderUserId: async () => user,
      linkUnlinkedUserByEmail: async () => null,
      updateEmail: async () => null,
      findActiveKomtingAssignment: async () => null,
    },
  };
}
function request(query = "") {
  return new Request("http://localhost/api/v1/admin/staff" + query, {
    headers: { Authorization: "Bearer test-token" },
  });
}
const repository: StaffManagementRepository = { list: async () => ({ items: [], totalItems: 0 }) };

describe("ADMIN staff listing (local mocks only)", () => {
  it("requires authenticated ACTIVE ADMIN before accessing repository", async () => {
    let accessed = false;
    for (const user of [
      null,
      { ...row, role: "STAFF" as const },
      { ...row, role: "KOMTING" as const },
      { ...row, account_status: "INACTIVE" as const },
    ]) {
      const response = await handleGet(request(), {
        sessionDeps: session(user),
        repository: {
          list: async () => {
            accessed = true;
            return { items: [], totalItems: 0 };
          },
        },
      });
      assert.equal(response.status, user ? 403 : 401);
      const body = await response.json();
      assert.ok(body.error.code);
      assert.ok(body.meta.request_id);
      assert.equal(accessed, false);
    }
  });
  it("parses filters and pagination and returns list envelope", async () => {
    const response = await handleGet(
      request("?search=Petugas&status=INACTIVE&page=2&page_size=10&sort_by=email&sort_order=asc"),
      {
        sessionDeps: session(row),
        repository: {
          list: async (params) => {
            assert.deepEqual(params, {
              search: "Petugas",
              status: "INACTIVE",
              page: 2,
              pageSize: 10,
              sortBy: "email",
              sortOrder: "asc",
            });
            return { items: [], totalItems: 25 };
          },
        },
      }
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.meta.pagination, {
      page: 2,
      page_size: 10,
      total_items: 25,
      total_pages: 3,
    });
    assert.deepEqual(body.data, []);
  });
  it("handles empty results and defaults", async () => {
    assert.deepEqual(parseStaffListQuery(request().url), {
      search: "",
      status: null,
      page: 1,
      pageSize: 20,
      sortBy: "created_at",
      sortOrder: "desc",
    });
    const response = await handleGet(request(), { sessionDeps: session(row), repository });
    assert.equal((await response.json()).meta.pagination.total_pages, 0);
  });
  it("rejects invalid, duplicate, unknown and injection-like query parameters", async () => {
    for (const query of [
      "page=0",
      "page=-1",
      "page=1.5",
      "page=1e2",
      "page=9007199254740991",
      "page=",
      "page_size=101",
      "page_size=0",
      "status=ALL",
      "status=",
      "sort_by=role",
      "sort_order=ASC",
      "sort_by=",
      "role=ADMIN",
      "page=1&page=2",
      "search=x&search=y",
      "search=x%2Cy",
      "search=%25",
      "search=" + "a".repeat(121),
    ]) {
      const response = await handleGet(request("?" + query), {
        sessionDeps: session(row),
        repository: {
          list: async () => {
            throw Error("Repository must not run");
          },
        },
      });
      assert.equal(response.status, 400, query);
      assert.equal((await response.json()).error.code, "INVALID_REQUEST");
    }
    assert.equal(
      parseStaffListQuery(request("?search=O%27Neil%20staff_1%40example.test").url).search,
      "O'Neil staff_1@example.test"
    );
  });
  it("accepts all schema statuses and allowlisted sort fields", () => {
    for (const status of ["ACTIVE", "INACTIVE", "PENDING_VERIFICATION", "REJECTED"])
      assert.equal(parseStaffListQuery(request("?status=" + status).url).status, status);
    for (const field of ["created_at", "full_name", "email", "account_status"])
      assert.equal(parseStaffListQuery(request("?sort_by=" + field).url).sortBy, field);
  });
  it("constrains repository to STAFF and safe columns with deterministic ordering", async () => {
    const calls: unknown[][] = [];
    const chain = {
      select: (...args: unknown[]) => {
        calls.push(["select", ...args]);
        return chain;
      },
      eq: (...args: unknown[]) => {
        calls.push(["eq", ...args]);
        return chain;
      },
      or: (...args: unknown[]) => {
        calls.push(["or", ...args]);
        return chain;
      },
      order: (...args: unknown[]) => {
        calls.push(["order", ...args]);
        return chain;
      },
      range: async (...args: unknown[]) => {
        calls.push(["range", ...args]);
        return {
          data: [{ ...row, role: "STAFF", secret: "must-not-leak" }, row],
          count: 1,
          error: null,
        };
      },
    };
    const client = {
      from: (table: string) => {
        assert.equal(table, "users");
        return chain;
      },
    } as unknown as Parameters<typeof createStaffManagementRepository>[0];
    const result = await createStaffManagementRepository(client).list(
      parseStaffListQuery(
        request("?search=staff_1&status=ACTIVE&page=2&page_size=5&sort_by=full_name&sort_order=asc")
          .url
      )
    );
    assert.deepEqual(calls, [
      [
        "select",
        "id,full_name,email,role,account_status,created_at,updated_at",
        { count: "exact" },
      ],
      ["eq", "role", "STAFF"],
      ["eq", "account_status", "ACTIVE"],
      ["or", "full_name.ilike.%staff\\_1%,email.ilike.%staff\\_1%"],
      ["order", "full_name", { ascending: true }],
      ["order", "id", { ascending: true }],
      ["range", 5, 9],
    ]);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0]?.role, "STAFF");
    assert.equal("auth_provider_user_id" in result.items[0]!, false);
    assert.equal("secret" in result.items[0]!, false);
  });
  it("redacts database errors", async () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      range: async () => ({ data: null, count: null, error: { message: "SECRET DB DETAILS" } }),
    };
    const client = { from: () => chain } as unknown as Parameters<
      typeof createStaffManagementRepository
    >[0];
    await assert.rejects(
      () => createStaffManagementRepository(client).list(parseStaffListQuery(request().url)),
      (error: unknown) =>
        error instanceof AuthError && error.status === 500 && !error.message.includes("SECRET")
    );
    const response = await handleGet(request(), {
      sessionDeps: session(row),
      repository: {
        list: async () => {
          throw Error("SECRET");
        },
      },
    });
    assert.equal(response.status, 500);
    assert.equal(JSON.stringify(await response.json()).includes("SECRET"), false);
  });
});
