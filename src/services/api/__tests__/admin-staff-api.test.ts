import { afterEach, describe, expect, it, vi } from "vitest";
import { apiServices } from "@/services/api/api-services";
import { setAccessTokenProvider } from "@/lib/api/client";

afterEach(() => {
  vi.restoreAllMocks();
  setAccessTokenProvider(null);
});
describe("STAFF listing HTTP adapter", () => {
  it("uses GET with encoded query and active session token", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [],
          meta: {
            request_id: "req_staff",
            pagination: { page: 2, page_size: 10, total_items: 0, total_pages: 0 },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    setAccessTokenProvider(() => "staff-list-token");
    const result = await apiServices.admin.listStaff({
      search: "name+tag@example.test",
      status: "INACTIVE",
      page: 2,
      page_size: 10,
      sort_by: "email",
      sort_order: "asc",
    });
    const [rawUrl, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const url = new URL(rawUrl, "http://localhost");
    expect(url.pathname).toBe("/api/v1/admin/staff");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      search: "name+tag@example.test",
      status: "INACTIVE",
      page: "2",
      page_size: "10",
      sort_by: "email",
      sort_order: "asc",
    });
    expect(options.method).toBe("GET");
    expect(options.body).toBeUndefined();
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer staff-list-token");
    expect(result.data).toEqual([]);
  });
  it("propagates the standard authorization error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { code: "FORBIDDEN", message: "Denied" },
          meta: { request_id: "req_denied" },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      )
    );
    await expect(apiServices.admin.listStaff()).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
      requestId: "req_denied",
    });
  });
});

describe("STAFF invitation HTTP adapter", () => {
  it("posts invitation with mandatory idempotency header and no password", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { id: "op-1", status: "INVITED" },
            meta: { request_id: "req_invite" },
          }),
          { status: 202, headers: { "Content-Type": "application/json" } }
        )
      );
    await apiServices.admin.inviteStaff(
      { full_name: "Petugas Baru", email: "staff@example.test" },
      "stable-test-key"
    );
    const [url, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/v1/admin/staff");
    expect(options.method).toBe("POST");
    expect(new Headers(options.headers).get("Idempotency-Key")).toBe("stable-test-key");
    expect(JSON.parse(options.body as string)).toEqual({
      full_name: "Petugas Baru",
      email: "staff@example.test",
    });
  });
  it("encodes operation ID and makes resend an explicit request", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            data: { id: "op-1", status: "INVITED" },
            meta: { request_id: "req_retry" },
          }),
          { status: 202, headers: { "Content-Type": "application/json" } }
        )
      );
    await apiServices.admin.retryStaffProvisioning("op/special", true);
    const [url, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/admin/staff/provisioning/op%2Fspecial/retry");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body as string)).toEqual({ resend: true });
  });
});
