import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StaffInvitationPanel } from "@/features/admin/staff-invitation-panel";
import { ApiClientError } from "@/lib/api/errors";
const invite = vi.fn(),
  list = vi.fn(),
  retry = vi.fn(),
  changed = vi.fn();
vi.mock("@/services", () => ({
  isMockMode: false,
  services: {
    admin: {
      inviteStaff: (...args: unknown[]) => invite(...args),
      listStaffProvisioning: (...args: unknown[]) => list(...args),
      retryStaffProvisioning: (...args: unknown[]) => retry(...args),
    },
  },
}));
const op = {
  id: "operation-1",
  email: "staff@example.test",
  full_name: "Petugas Baru",
  user_id: "staff-1",
  status: "INVITED",
  last_error: null,
  created_at: "2026-11-28T00:00:00Z",
  updated_at: "2026-11-28T00:00:00Z",
};
beforeEach(() => {
  vi.resetAllMocks();
  list.mockResolvedValue({ data: [], meta: { request_id: "req" } });
});
describe("STAFF invitation ADMIN UI", () => {
  it("submits name/email, holds duplicate clicks, and refreshes status", async () => {
    const user = userEvent.setup();
    let resolve: ((value: unknown) => void) | undefined;
    invite.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      })
    );
    render(<StaffInvitationPanel onChanged={changed} />);
    await user.click(screen.getByRole("button", { name: "Undang STAFF" }));
    await user.type(screen.getByLabelText(/Nama Lengkap STAFF/), "Petugas Baru");
    await user.type(screen.getByLabelText(/Email STAFF/), "staff@example.test");
    await user.click(screen.getByRole("button", { name: "Kirim Undangan" }));
    expect(screen.getByRole("button", { name: "Memproses Undangan..." })).toBeDisabled();
    expect(invite).toHaveBeenCalledTimes(1);
    expect(invite).toHaveBeenCalledWith(
      { full_name: "Petugas Baru", email: "staff@example.test" },
      expect.any(String)
    );
    resolve?.({ data: op });
    expect(await screen.findByText(/Undangan dikirim\. STAFF belum/)).toBeInTheDocument();
    await waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
      expect(list).toHaveBeenCalledTimes(2);
    });
  });
  it("keeps the idempotency key on timeout and displays safe error", async () => {
    const user = userEvent.setup();
    invite.mockRejectedValue(new ApiClientError({ status: 504, code: "TIMEOUT" }));
    render(<StaffInvitationPanel onChanged={changed} />);
    await user.click(screen.getByRole("button", { name: "Undang STAFF" }));
    await user.type(screen.getByLabelText(/Nama Lengkap STAFF/), "Petugas Baru");
    await user.type(screen.getByLabelText(/Email STAFF/), "staff@example.test");
    await user.click(screen.getByRole("button", { name: "Kirim Undangan" }));
    await screen.findByText("Undangan Belum Berhasil");
    await user.click(screen.getByRole("button", { name: "Kirim Undangan" }));
    await waitFor(() => expect(invite).toHaveBeenCalledTimes(2));
    expect(invite.mock.calls[0]?.[1]).toBe(invite.mock.calls[1]?.[1]);
  });
  it("requires confirmation to resend and only uses provisioning retry", async () => {
    const user = userEvent.setup();
    list.mockResolvedValue({ data: [op] });
    retry.mockResolvedValue({ data: op });
    render(<StaffInvitationPanel onChanged={changed} />);
    await screen.findByText("staff@example.test");
    await user.click(screen.getByRole("button", { name: "Kirim Ulang Undangan" }));
    expect(retry).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Ya, Kirim Ulang" }));
    await waitFor(() => expect(retry).toHaveBeenCalledWith("operation-1", true));
    expect(
      screen.queryByRole("button", { name: /edit|nonaktifkan|aktifkan akun/i })
    ).not.toBeInTheDocument();
  });
  it("handles missing migration/provider config with status retry", async () => {
    const user = userEvent.setup();
    list.mockRejectedValueOnce(
      new ApiClientError({ status: 503, code: "STAFF_PROVISIONING_UNAVAILABLE" })
    );
    render(<StaffInvitationPanel onChanged={changed} />);
    expect(await screen.findByText("Status Undangan Belum Tersedia")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Coba Lagi" }));
    expect(await screen.findByText("Belum ada operasi undangan STAFF.")).toBeInTheDocument();
  });
});
