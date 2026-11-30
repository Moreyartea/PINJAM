import { beforeEach, describe, expect, it, vi } from "vitest";

const handlers = vi.hoisted(() => ({
  auditGet: vi.fn(),
  staffGet: vi.fn(),
  expiryPost: vi.fn(),
  midnightPost: vi.fn(),
  pickupReminderPost: vi.fn(),
  outboxGet: vi.fn(),
  outboxPost: vi.fn(),
  overduePost: vi.fn(),
  komtingGet: vi.fn(),
  dashboardGet: vi.fn(),
  maintenanceGet: vi.fn(),
  completePost: vi.fn(),
  startPost: vi.fn(),
  invitationPost: vi.fn(),
}));
vi.mock("@/app/api/v1/admin/audit-logs/handler", () => ({ handleGet: handlers.auditGet }));
vi.mock("@/app/api/v1/admin/staff/handler", () => ({ handleGet: handlers.staffGet }));
vi.mock("@/lib/staff/staff-invitation-http", () => ({
  adminInvitationRequest: handlers.invitationPost,
}));
vi.mock("@/app/api/v1/cron/booking-expiry/handler", () => ({ handlePost: handlers.expiryPost }));
vi.mock("@/app/api/v1/cron/booking-midnight/handler", () => ({
  handlePost: handlers.midnightPost,
}));
vi.mock("@/app/api/v1/cron/booking-pickup-reminders/handler", () => ({
  handlePost: handlers.pickupReminderPost,
}));
vi.mock("@/app/api/v1/cron/email-outbox/handler", () => ({
  handleGet: handlers.outboxGet,
  handlePost: handlers.outboxPost,
}));
vi.mock("@/app/api/v1/cron/loan-overdue-reminders/handler", () => ({
  handlePost: handlers.overduePost,
}));
vi.mock("@/app/api/v1/komting/dashboard/handler", () => ({ handleGet: handlers.komtingGet }));
vi.mock("@/app/api/v1/staff/dashboard/handler", () => ({ handleGet: handlers.dashboardGet }));
vi.mock("@/app/api/v1/staff/maintenance/handler", () => ({ handleGet: handlers.maintenanceGet }));
vi.mock("@/app/api/v1/staff/maintenance/[maintenanceId]/complete/handler", () => ({
  handlePost: handlers.completePost,
}));
vi.mock("@/app/api/v1/staff/projectors/[projectorId]/maintenance/handler", () => ({
  handlePost: handlers.startPost,
}));

import * as audit from "@/app/api/v1/admin/audit-logs/route";
import * as staff from "@/app/api/v1/admin/staff/route";
import * as expiry from "@/app/api/v1/cron/booking-expiry/route";
import * as midnight from "@/app/api/v1/cron/booking-midnight/route";
import * as pickup from "@/app/api/v1/cron/booking-pickup-reminders/route";
import * as outbox from "@/app/api/v1/cron/email-outbox/route";
import * as overdue from "@/app/api/v1/cron/loan-overdue-reminders/route";
import * as komting from "@/app/api/v1/komting/dashboard/route";
import * as dashboard from "@/app/api/v1/staff/dashboard/route";
import * as maintenance from "@/app/api/v1/staff/maintenance/route";
import * as complete from "@/app/api/v1/staff/maintenance/[maintenanceId]/complete/route";
import * as start from "@/app/api/v1/staff/projectors/[projectorId]/maintenance/route";

const routes = [
  ["audit", audit, "GET", handlers.auditGet],
  ["staff", staff, "GET", handlers.staffGet],
  ["expiry", expiry, "POST", handlers.expiryPost],
  ["midnight", midnight, "POST", handlers.midnightPost],
  ["pickup reminder", pickup, "POST", handlers.pickupReminderPost],
  ["outbox GET", outbox, "GET", handlers.outboxGet],
  ["outbox POST", outbox, "POST", handlers.outboxPost],
  ["overdue", overdue, "POST", handlers.overduePost],
  ["komting dashboard", komting, "GET", handlers.komtingGet],
  ["staff dashboard", dashboard, "GET", handlers.dashboardGet],
  ["maintenance list", maintenance, "GET", handlers.maintenanceGet],
] as const;

describe("Next.js production route boundaries", () => {
  beforeEach(() => vi.resetAllMocks());

  it.each(routes)(
    "%s forwards the unchanged request and response without dependency injection exports",
    async (_name, module, method, handler) => {
      const request = new Request("http://localhost/api/test", { method });
      const response = new Response("unchanged", {
        status: 202,
        headers: { "x-test": "preserved" },
      });
      handler.mockResolvedValueOnce(response);
      const entry = module[method as keyof typeof module] as (
        request: Request
      ) => Promise<Response>;
      expect(await entry(request)).toBe(response);
      expect(handler).toHaveBeenCalledExactlyOnceWith(request);
      expect(Object.keys(module).every((key) => ["GET", "POST", "runtime"].includes(key))).toBe(
        true
      );
      if ("runtime" in module) expect(module.runtime).toBe("nodejs");
    }
  );

  it("keeps the staff invitation POST dispatch intact", async () => {
    const request = new Request("http://localhost/api/v1/admin/staff", { method: "POST" });
    const response = new Response("invite mock", { status: 201 });
    handlers.invitationPost.mockResolvedValueOnce(response);
    expect(await staff.POST(request)).toBe(response);
    expect(handlers.invitationPost).toHaveBeenCalledExactlyOnceWith(request, "create");
  });

  it("forwards async maintenanceId context unchanged", async () => {
    const request = new Request("http://localhost/api/test", { method: "POST" });
    const context = { params: Promise.resolve({ maintenanceId: "maintenance-test" }) };
    const response = new Response("complete", { status: 200 });
    handlers.completePost.mockResolvedValueOnce(response);
    expect(await complete.POST(request, context)).toBe(response);
    expect(handlers.completePost).toHaveBeenCalledExactlyOnceWith(request, context);
    expect(Object.keys(complete)).toEqual(["POST"]);
  });

  it("forwards async projectorId context unchanged", async () => {
    const request = new Request("http://localhost/api/test", { method: "POST" });
    const context = { params: Promise.resolve({ projectorId: "projector-test" }) };
    const response = new Response("start", { status: 201 });
    handlers.startPost.mockResolvedValueOnce(response);
    expect(await start.POST(request, context)).toBe(response);
    expect(handlers.startPost).toHaveBeenCalledExactlyOnceWith(request, context);
    expect(Object.keys(start)).toEqual(["POST"]);
  });
});
