import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminShell } from "@/components/layout/admin-shell";
import { StaffShell } from "@/components/layout/staff-shell";
import { KomtingShell } from "@/components/layout/komting-shell";
import { getActiveNavIndex } from "@/components/layout/active-navigation";
import type { UserProfile, UserRole } from "@/types/domain";

let pathname = "/admin";
let role: UserRole = "ADMIN";
const signOut = vi.fn();
const router = { replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => router }));
vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: {
      id: "unit-user",
      email: "unit@example.test",
      full_name: "Unit",
      role,
      account_status: "ACTIVE",
    } satisfies UserProfile,
    signOut,
  }),
}));
function shell(selected: "ADMIN" | "STAFF" | "KOMTING") {
  const Component = { ADMIN: AdminShell, STAFF: StaffShell, KOMTING: KomtingShell }[selected];
  return (
    <Component>
      <div>Konten pengujian</div>
    </Component>
  );
}
function expectActive(nav: HTMLElement, href: string | null) {
  const active = within(nav).queryAllByRole("link", { current: "page" });
  expect(active).toHaveLength(href === null ? 0 : 1);
  if (href !== null) {
    expect(active[0]).toHaveAttribute("href", href);
    expect(active[0]).toHaveClass("bg-[var(--color-primary)]");
  }
  for (const link of within(nav).getAllByRole("link")) {
    if (link !== active[0]) {
      expect(link).not.toHaveAttribute("aria-current");
      expect(link).not.toHaveClass("bg-[var(--color-primary)]");
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  pathname = "/admin";
  role = "ADMIN";
});

describe("one active menu in each actual role shell", () => {
  it.each([
    ["ADMIN", "/admin", "/admin"],
    ["ADMIN", "/admin/?view=summary", "/admin"],
    ["ADMIN", "/admin/projectors", "/admin/projectors"],
    ["ADMIN", "/admin/projectors/unit-1/edit/?tab=details", "/admin/projectors"],
    ["ADMIN", "/admin/assignments/assignment-1", "/admin/assignments"],
    ["ADMIN", "/admin/staff/user-1", "/admin/staff"],
    ["ADMIN", "/administrator", null],
    ["ADMIN", "/admin/projectors-old", null],
    ["STAFF", "/staff", "/staff"],
    ["STAFF", "/staff/?tab=summary", "/staff"],
    ["STAFF", "/staff/scan", "/staff/scan"],
    ["STAFF", "/staff/loans/loan-1/return/", "/staff/loans"],
    ["STAFF", "/staff/maintenance/record-1?tab=detail", "/staff/maintenance"],
    ["STAFF", "/staff/loans-old", null],
    ["STAFF", "/staffing", null],
    ["KOMTING", "/komting", "/komting"],
    ["KOMTING", "/komting/?tab=summary", "/komting"],
    ["KOMTING", "/komting/projectors/unit-1", "/komting/projectors"],
    ["KOMTING", "/komting/bookings/booking-1?tab=qr", "/komting/bookings"],
    ["KOMTING", "/komting/bookings/new", "/komting/bookings/new"],
    ["KOMTING", "/komting/bookings/new/confirmation/", "/komting/bookings/new"],
    ["KOMTING", "/komting/bookings/newer", "/komting/bookings"],
    ["KOMTING", "/komting/bookings-old", null],
    ["KOMTING", "/application/status/?view=current", "/application/status"],
  ] as const)("%s at %s selects only %s", (selected, path, expected) => {
    role = selected;
    pathname = path;
    render(shell(selected));
    expectActive(screen.getByRole("navigation", { name: "Navigasi utama" }), expected);
    expect(signOut).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("keeps STAFF operations selected when ADMIN uses the StaffShell", () => {
    pathname = "/staff/bookings/booking-1";
    render(shell("STAFF"));
    expectActive(screen.getByRole("navigation"), "/staff/bookings");
    expect(screen.getByRole("link", { name: /Dashboard ADMIN/ })).not.toHaveAttribute(
      "aria-current"
    );
  });
});

describe("most specific internal pathname selection", () => {
  it("selects the longest eligible path independent of item order", () => {
    const paths = [
      { href: "/komting/bookings" },
      { href: "/komting" },
      { href: "/komting/bookings/new" },
    ];
    expect(getActiveNavIndex(paths, "/komting/bookings/new/")).toBe(2);
    expect(getActiveNavIndex([...paths].reverse(), "/komting/bookings/new")).toBe(0);
  });
  it("normalizes query/hash/trailing slash and breaks equivalent-path ties with one winner", () => {
    const paths = [{ href: "/admin/projectors/?view=one" }, { href: "/admin/projectors?view=two" }];
    expect(getActiveNavIndex(paths, "/admin/projectors/?view=two#details")).toBe(0);
  });
  it("does not mark root links on unrelated descendants or accept relative/external links", () => {
    const paths = [
      { href: "/" },
      { href: "/admin" },
      { href: "https://external.invalid/admin" },
      { href: "//external.invalid/admin" },
      { href: "#admin" },
    ];
    expect(getActiveNavIndex(paths, "/admin/projectors")).toBe(-1);
    expect(getActiveNavIndex(paths, "/")).toBe(0);
    expect(getActiveNavIndex(paths, null)).toBe(-1);
    expect(getActiveNavIndex(paths, undefined)).toBe(-1);
    expect(getActiveNavIndex(paths, "")).toBe(-1);
  });
});

describe("mobile navigation preserves the same single active item", () => {
  it.each([
    [
      "ADMIN",
      "/admin/projectors/unit-1",
      "/admin/projectors",
      "/admin/audit-logs",
      "/admin/audit-logs",
    ],
    [
      "STAFF",
      "/staff/loans/loan-1/return/",
      "/staff/loans",
      "/staff/bookings/booking-1",
      "/staff/bookings",
    ],
    [
      "KOMTING",
      "/komting/bookings/new/",
      "/komting/bookings/new",
      "/komting/bookings/booking-1",
      "/komting/bookings",
    ],
  ] as const)(
    "%s updates both lists and retains drawer close/focus/scroll behavior",
    async (selected, path, initial, next, expected) => {
      const user = userEvent.setup();
      role = selected;
      pathname = path;
      const view = render(shell(selected));
      const button = screen.getByRole("button", { name: "Buka menu navigasi" });
      await user.click(button);
      const dialog = screen.getByRole("dialog", { name: "Menu navigasi" });
      expect(button).toHaveAttribute("aria-expanded", "true");
      expect(document.body.style.overflow).toBe("hidden");
      expectActive(within(dialog).getByRole("navigation"), initial);
      for (const nav of screen.getAllByRole("navigation")) expectActive(nav, initial);

      pathname = next;
      view.rerender(shell(selected));
      for (const nav of screen.getAllByRole("navigation")) expectActive(nav, expected);
      const link = within(dialog).getByRole("link", { current: "page" });
      // Prevent jsdom's native document navigation while exercising the actual Next Link onClick.
      link.addEventListener("click", (event) => event.preventDefault());
      await user.click(link);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(button).toHaveFocus();
      expect(document.body.style.overflow).toBe("");
      expectActive(screen.getByRole("navigation"), expected);
      expect(signOut).not.toHaveBeenCalled();
    }
  );
});
