import { afterEach, describe, expect, it, vi } from "vitest";
import { apiServices } from "@/services/api/api-services";
import { setAccessTokenProvider } from "@/lib/api/client";
afterEach(() => {
  vi.restoreAllMocks();
  setAccessTokenProvider(null);
});
const ok = () =>
  new Response(JSON.stringify({ data: {}, meta: { request_id: "req_management" } }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
describe("ADMIN management backend adapters", () => {
  it("edits STAFF name only with CAS and idempotency header", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok());
    await apiServices.admin.updateStaff(
      "staff/encoded",
      { full_name: "New Name", expected_value: "Old Name" },
      "management_key_01"
    );
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/admin/staff/staff%2Fencoded");
    expect(init.method).toBe("PATCH");
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("management_key_01");
    expect(JSON.parse(init.body as string)).toEqual({
      full_name: "New Name",
      expected_value: "Old Name",
    });
  });
  it.each(["activate", "deactivate"] as const)(
    "uses explicit %s endpoint without retry",
    async (action) => {
      const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok());
      const body = { reason: "ADMIN confirmed status update", confirmed: true as const };
      await (
        action === "activate" ? apiServices.admin.activateStaff : apiServices.admin.deactivateStaff
      )("staff-id", body, "management_key_02");
      const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
      expect(url).toContain(`/admin/staff/staff-id/${action}`);
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body as string)).toEqual(body);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  );
  it("lists catalogs using encoded query and authorization", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => ok());
    setAccessTokenProvider(() => "offline-adapter-token");
    await apiServices.admin.listClasses({
      status: "INACTIVE",
      search: "IF + A",
      page: 2,
      page_size: 10,
    });
    await apiServices.admin.listAcademicPeriods({
      status: "ACTIVE",
      sort_by: "starts_on",
      sort_order: "asc",
    });
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url, "http://localhost");
    expect(parsed.pathname).toBe("/api/v1/admin/classes");
    expect(parsed.searchParams.get("search")).toBe("IF + A");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer offline-adapter-token");
    expect(fetch.mock.calls[1]![0]).toContain("/admin/academic-periods");
  });
  it("creates and updates independent catalogs with idempotency and expected timestamp", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => ok());
    await apiServices.admin.saveClass(null, { name: "IF-01", status: "ACTIVE" }, "class_key_01");
    await apiServices.admin.saveAcademicPeriod(
      "period/id",
      {
        code: "2026_GANJIL",
        label: "Semester Ganjil",
        starts_on: "2026-08-01",
        ends_on: "2027-01-31",
        status: "INACTIVE",
        expected_updated_at: "2026-11-29T00:00:00.123456Z",
      },
      "period_key_01"
    );
    expect(fetch.mock.calls[0]![1]?.method).toBe("POST");
    expect(fetch.mock.calls[1]![1]?.method).toBe("PATCH");
    expect(fetch.mock.calls[1]![0]).toContain("/academic-periods/period%2Fid");
    expect(JSON.parse(fetch.mock.calls[1]![1]?.body as string).expected_updated_at).toBe(
      "2026-11-29T00:00:00.123456Z"
    );
  });
  it("propagates conflict without automatic mutation retry", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "CLASS_IN_USE", message: "Class in use" },
          meta: { request_id: "req_conflict" },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    );
    await expect(
      apiServices.admin.saveClass(
        "class-id",
        { name: "IF-01", status: "INACTIVE", expected_updated_at: "2026-11-29T00:00:00Z" },
        "class_key_02"
      )
    ).rejects.toMatchObject({ status: 409, code: "CLASS_IN_USE" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
