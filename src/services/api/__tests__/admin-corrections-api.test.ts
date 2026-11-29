import { afterEach, describe, expect, it, vi } from "vitest";
import { apiServices } from "@/services/api/api-services";
import { setAccessTokenProvider } from "@/lib/api/client";
afterEach(() => {
  vi.restoreAllMocks();
  setAccessTokenProvider(null);
});
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
describe("MOD14 API adapter", () => {
  it("GET context uses the loan corrections resource and active bearer", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        response({ data: { fields: [] }, meta: { request_id: "req_context" } })
      );
    setAccessTokenProvider(() => "offline-session");
    await apiServices.admin.getCorrectionContext("loan-id");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/admin/transactions/loan-id/corrections");
    expect(options.method).toBe("GET");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer offline-session");
  });
  it("POST carries explicit expected_value and Idempotency-Key", async () => {
    const body = {
      reason: "Correct representative name.",
      correction: {
        field: "representative_name" as const,
        expected_value: "Old",
        new_value: "New",
      },
    };
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(response({ data: { audit_log_id: "audit" } }));
    await apiServices.admin.correctTransaction("loan-id", body, "corr_001");
    const [url, options] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/admin/transactions/loan-id/corrections");
    expect(options.method).toBe("POST");
    expect(new Headers(options.headers).get("Idempotency-Key")).toBe("corr_001");
    expect(JSON.parse(options.body as string)).toEqual(body);
  });
  it("propagates conflict without a second HTTP request", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        response(
          {
            error: { code: "CORRECTION_CONFLICT", message: "Value changed" },
            meta: { request_id: "req_conflict" },
          },
          409
        )
      );
    await expect(
      apiServices.admin.correctTransaction(
        "loan-id",
        {
          reason: "Correction reason.",
          correction: { field: "return_inspections.note", expected_value: null, new_value: "New" },
        },
        "corr_001"
      )
    ).rejects.toMatchObject({ status: 409, code: "CORRECTION_CONFLICT" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
