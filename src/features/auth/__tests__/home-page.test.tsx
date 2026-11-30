import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { ApiClientError } from "@/lib/api/errors";
import type { AuthContextValue } from "@/lib/auth/auth-context";
import type { UserProfile } from "@/types/domain";

const replace = vi.fn();
const router = { replace };
const refreshMe = vi.fn();
const signOut = vi.fn();
const clearError = vi.fn();
let auth: Pick<AuthContextValue, "status" | "user" | "error">;

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({ ...auth, refreshMe, signOut, clearError }),
}));
function profile(role: UserProfile["role"], account_status = "ACTIVE"): UserProfile {
  return { id: "unit-user", email: "unit@example.test", full_name: "Unit", role, account_status };
}
const networkError = () => new ApiClientError({ status: 503, code: "NETWORK_ERROR" });

describe("HomePage authentication navigation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth = { status: "loading", user: null, error: null };
  });

  it("shows loading and waits for the provider even if an old profile is available", () => {
    auth.user = profile("ADMIN");
    render(<HomePage />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Memeriksa sesi pengguna...");
    expect(replace).not.toHaveBeenCalled();
    expect(refreshMe).not.toHaveBeenCalled();
  });

  it.each(["unauthenticated", "expired"] as const)("redirects %s to login", async (status) => {
    auth = { status, user: profile("ADMIN"), error: null };
    render(<HomePage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["KOMTING", "ACTIVE", "/komting"],
    ["KOMTING", "PENDING_VERIFICATION", "/application/status"],
    ["STAFF", "ACTIVE", "/staff"],
    ["ADMIN", "ACTIVE", "/admin"],
  ] as const)(
    "redirects %s %s to %s using the existing navigation policy",
    async (role, status, target) => {
      auth = { status: "authenticated", user: profile(role, status), error: null };
      render(<HomePage />);
      await waitFor(() => expect(replace).toHaveBeenCalledWith(target));
      expect(replace).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/Fondasi Aplikasi/)).not.toBeInTheDocument();
    }
  );

  it("never renders a dashboard when authenticated state has no profile", async () => {
    auth.status = "authenticated";
    render(<HomePage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  });

  it("keeps network errors on the home page without clearing or signing out the session", () => {
    auth = { status: "error", user: profile("STAFF"), error: networkError() };
    render(<HomePage />);
    expect(screen.getByRole("alert")).toHaveTextContent("Gagal Memuat Sesi");
    expect(screen.getByRole("alert")).toHaveTextContent("Periksa koneksi jaringan");
    expect(screen.getByRole("button", { name: "Coba Lagi" })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(refreshMe).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(clearError).not.toHaveBeenCalled();
  });

  it("retries through refreshMe, waits while pending, then redirects after recovery", async () => {
    const user = userEvent.setup();
    auth = { status: "error", user: null, error: networkError() };
    let complete!: (value: UserProfile) => void;
    refreshMe.mockImplementationOnce(
      () =>
        new Promise<UserProfile>((resolve) => {
          complete = resolve;
        })
    );
    render(<HomePage />);
    await user.click(screen.getByRole("button", { name: "Coba Lagi" }));
    expect(refreshMe).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Mencoba kembali...");
    expect(screen.queryByRole("button", { name: "Coba Lagi" })).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    await act(async () => {
      const recovered = profile("ADMIN");
      auth = { status: "authenticated", user: recovered, error: null };
      complete(recovered);
    });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/admin"));
  });

  it("handles a rejected provider-session retry safely and allows another attempt", async () => {
    const user = userEvent.setup();
    auth = { status: "error", user: null, error: networkError() };
    refreshMe.mockImplementationOnce(async () => {
      auth = { status: "loading", user: null, error: null };
      throw new TypeError("unit-private-network-details");
    });
    render(<HomePage />);
    await user.click(screen.getByRole("button", { name: "Coba Lagi" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Periksa koneksi jaringan");
    expect(screen.getByRole("alert")).not.toHaveTextContent("unit-private-network-details");
    expect(replace).not.toHaveBeenCalled();
    refreshMe.mockImplementationOnce(async () => {
      const recovered = profile("STAFF");
      auth = { status: "authenticated", user: recovered, error: null };
      return recovered;
    });
    await user.click(screen.getByRole("button", { name: "Coba Lagi" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/staff"));
    expect(refreshMe).toHaveBeenCalledTimes(2);
    expect(signOut).not.toHaveBeenCalled();
  });

  it.each(["authenticated", "unauthenticated", "expired"] as const)(
    "respects a newer %s provider result after a failed retry",
    async (status) => {
      const user = userEvent.setup();
      auth = { status: "error", user: null, error: networkError() };
      refreshMe.mockImplementationOnce(async () => {
        auth = { status: "loading", user: null, error: null };
        throw new TypeError("unit-network-failure");
      });
      const view = render(<HomePage />);
      await user.click(screen.getByRole("button", { name: "Coba Lagi" }));
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      auth = { status, user: status === "authenticated" ? profile("STAFF") : null, error: null };
      view.rerender(<HomePage />);
      await waitFor(() =>
        expect(replace).toHaveBeenCalledWith(status === "authenticated" ? "/staff" : "/login")
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
  );
});
