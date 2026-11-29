import { afterEach, describe, it, expect, vi } from "vitest";
import { apiServices } from "@/services/api/api-services";
import { setAccessTokenProvider } from "@/lib/api/client";
afterEach(() => {
  vi.restoreAllMocks();
  setAccessTokenProvider(null);
});
const response = () =>
  new Response(JSON.stringify({ data: { eligible: true }, meta: { request_id: "req_local" } }), {
    headers: { "Content-Type": "application/json" },
  });
describe("ADMIN late pickup adapter", () => {
  it("preview uses body not query string for QR and no mutation key", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response());
    await apiServices.admin.previewLatePickup("id", "opaque");
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/admin/bookings/id/late-pickup/preview");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ qr_payload: "opaque" });
    expect(new Headers(init.headers).get("Idempotency-Key")).toBeNull();
  });
  it("confirmation includes explicit reason and idempotency key", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response());
    const body = {
      reason: "Verifikasi unit dan keterlambatan.",
      confirmed: true as const,
      qr_payload: "opaque",
      received_by: "KOMTING" as const,
    };
    await apiServices.admin.confirmLatePickup("id", body, "late_0001");
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/admin/bookings/id/late-pickup");
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("late_0001");
    expect(JSON.parse(init.body as string)).toEqual(body);
  });
  it("scanner LATE_PICKUP action is exposed separately from normal STAFF pickup", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response());
    await apiServices.admin.previewLateQr("opaque");
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/staff/qr/validate");
    expect(JSON.parse(init.body as string)).toEqual({
      action: "LATE_PICKUP",
      qr_payload: "opaque",
    });
  });
});
