import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StaffInvitationView } from "@/features/auth/staff-invitation-view";
import { ApiClientError } from "@/lib/api/errors";
const request = vi.fn();
vi.mock("@/lib/api/client", () => ({ apiRequest: (...args: unknown[]) => request(...args) }));
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/staff/invitation");
});
describe("STAFF invitation acceptance UI", () => {
  it("removes fragment, verifies invite, then sets password and directs to login", async () => {
    window.history.replaceState(
      null,
      "",
      "/staff/invitation#token_hash=secret-invite-hash&type=invite"
    );
    request
      .mockResolvedValueOnce({ data: { ready: true } })
      .mockResolvedValueOnce({ data: { ready: true } })
      .mockResolvedValueOnce({ data: { success: true } });
    const user = userEvent.setup();
    render(<StaffInvitationView />);
    await screen.findByLabelText(/Password Baru/);
    expect(window.location.hash).toBe("");
    expect(request).toHaveBeenNthCalledWith(1, "/staff-onboarding/accept", {
      method: "POST",
      body: { token_hash: "secret-invite-hash", type: "invite" },
    });
    await user.type(screen.getByLabelText(/Password Baru/), "LongNewPassword123!");
    await user.type(screen.getByLabelText(/Konfirmasi Password/), "LongNewPassword123!");
    await user.click(screen.getByRole("button", { name: "Simpan Password dan Selesaikan" }));
    expect(await screen.findByText("Akun STAFF Siap")).toBeInTheDocument();
    expect(request).toHaveBeenLastCalledWith("/staff-onboarding/complete", {
      method: "POST",
      body: { password: "LongNewPassword123!" },
    });
    expect(screen.getByRole("link", { name: "Ke Halaman Login" })).toHaveAttribute(
      "href",
      "/login"
    );
    expect(screen.queryByText(/secret-invite-hash/)).not.toBeInTheDocument();
  });
  it("reports expired tokens without showing tokens or allowing activation", async () => {
    window.history.replaceState(
      null,
      "",
      "/staff/invitation#token_hash=expired-secret&type=invite"
    );
    request.mockRejectedValueOnce(
      new ApiClientError({
        status: 401,
        code: "INVITATION_INVALID",
        message: "Undangan kedaluwarsa.",
      })
    );
    render(<StaffInvitationView />);
    expect(await screen.findByText("Undangan kedaluwarsa.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Password Baru/)).not.toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });
  it("resumes HttpOnly onboarding session and blocks mismatched confirmation", async () => {
    request.mockResolvedValueOnce({ data: { ready: true } });
    const user = userEvent.setup();
    render(<StaffInvitationView />);
    await screen.findByLabelText(/Password Baru/);
    await user.type(screen.getByLabelText(/Password Baru/), "LongNewPassword123!");
    await user.type(screen.getByLabelText(/Konfirmasi Password/), "OtherNewPassword123!");
    await user.click(screen.getByRole("button", { name: "Simpan Password dan Selesaikan" }));
    expect(await screen.findByText(/Gunakan password 12–128/)).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("retains form after completion error for safe retry", async () => {
    request
      .mockResolvedValueOnce({ data: { ready: true } })
      .mockRejectedValueOnce(
        new ApiClientError({ status: 503, code: "AUTH_UNAVAILABLE", message: "Coba kembali." })
      );
    const user = userEvent.setup();
    render(<StaffInvitationView />);
    await screen.findByLabelText(/Password Baru/);
    await user.type(screen.getByLabelText(/Password Baru/), "LongNewPassword123!");
    await user.type(screen.getByLabelText(/Konfirmasi Password/), "LongNewPassword123!");
    await user.click(screen.getByRole("button", { name: "Simpan Password dan Selesaikan" }));
    await waitFor(() => expect(screen.getByText("Coba kembali.")).toBeInTheDocument());
    expect(screen.getByLabelText(/Password Baru/)).toBeEnabled();
  });
});
