import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "@/lib/api/errors";
import { KomtingRegistrationFlow } from "../komting-registration-flow";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  signup: vi.fn(),
  signin: vi.fn(),
  status: vi.fn(),
  provision: vi.fn(),
  classes: vi.fn(),
  submit: vi.fn(),
}));
vi.mock("@/services", () => ({ isMockMode: false }));
vi.mock("@/lib/auth/supabase-client", () => ({
  getSupabaseClient: () => ({
    auth: { getSession: mocks.session, signUp: mocks.signup, signInWithPassword: mocks.signin },
  }),
}));
vi.mock("@/services/api/komting-registration", () => ({
  komtingRegistration: {
    status: mocks.status,
    provision: mocks.provision,
    classes: mocks.classes,
    submit: mocks.submit,
  },
}));
vi.mock("../register-application-form", () => ({
  RegisterApplicationForm: (props: { classes: { name: string }[]; initialEmail: string }) => (
    <div>
      Form pengajuan: {props.initialEmail}; {props.classes.map((c) => c.name).join(",")}
    </div>
  ),
}));
const profile = {
  full_name: "Candidate",
  email: "candidate@example.test",
  account_status: "PENDING_VERIFICATION",
  role: "KOMTING",
};
describe("KOMTING registration flow", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.session.mockResolvedValue({ data: { session: null } });
    mocks.signup.mockResolvedValue({ data: {}, error: null });
    mocks.classes.mockResolvedValue({
      data: { items: [{ id: "class1", name: "IF-ACTIVE" }], total: 1 },
    });
  });
  it("signs up through Supabase with no role/status claims and waits for verification", async () => {
    const user = userEvent.setup();
    render(<KomtingRegistrationFlow />);
    await user.type(await screen.findByLabelText(/Email/), "candidate@example.test");
    await user.type(screen.getByLabelText(/Kata sandi/), "local-test-password");
    await user.click(screen.getByRole("button", { name: "Daftar dan verifikasi email" }));
    await screen.findByText(/Jika pendaftaran dapat diproses/);
    expect(mocks.signup).toHaveBeenCalledWith({
      email: "candidate@example.test",
      password: "local-test-password",
      options: { emailRedirectTo: `${window.location.origin}/verify-email` },
    });
    expect(mocks.provision).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("does not provision or submit for an unverified session", async () => {
    mocks.session.mockResolvedValue({ data: { session: { user: { email_confirmed_at: null } } } });
    render(<KomtingRegistrationFlow />);
    await screen.findByText(/Jika pendaftaran dapat diproses/);
    expect(mocks.status).not.toHaveBeenCalled();
    expect(mocks.provision).not.toHaveBeenCalled();
  });
  it("lets a verified user without a profile provision only a pending candidate", async () => {
    const user = userEvent.setup();
    mocks.session.mockResolvedValue({
      data: { session: { user: { email_confirmed_at: "verified" } } },
    });
    mocks.status
      .mockRejectedValueOnce(
        new ApiClientError({ status: 403, code: "FORBIDDEN", message: "No profile" })
      )
      .mockResolvedValue({ data: { profile, application: null } });
    mocks.provision.mockResolvedValue({ data: { profile, application: null } });
    render(<KomtingRegistrationFlow />);
    await user.type(await screen.findByLabelText(/Nama lengkap/), "Candidate");
    await user.click(screen.getByRole("button", { name: "Buat profil calon KOMTING" }));
    await screen.findByText(/IF-ACTIVE/);
    expect(mocks.provision).toHaveBeenCalledWith("Candidate");
    expect(mocks.classes).toHaveBeenCalledWith(1);
  });
  it("shows pending status without an operational dashboard", async () => {
    mocks.session.mockResolvedValue({
      data: { session: { user: { email_confirmed_at: "verified" } } },
    });
    mocks.status.mockResolvedValue({
      data: { profile, application: { status: "PENDING_VERIFICATION" } },
    });
    render(<KomtingRegistrationFlow />);
    await screen.findByText(/Status pengajuan: PENDING_VERIFICATION/);
    expect(screen.getByText(/memerlukan persetujuan ADMIN/)).toBeInTheDocument();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("shows signup failure without provisioning a profile", async () => {
    const user = userEvent.setup();
    mocks.signup.mockResolvedValue({ error: { status: 429, message: "Rate limit" } });
    render(<KomtingRegistrationFlow />);
    await user.type(await screen.findByLabelText(/Email/), "candidate@example.test");
    await user.type(screen.getByLabelText(/Kata sandi/), "local-test-password");
    await user.click(screen.getByRole("button", { name: "Daftar dan verifikasi email" }));
    await waitFor(() => expect(screen.getByLabelText(/Kata sandi/)).toHaveValue(""));
    expect(mocks.provision).not.toHaveBeenCalled();
  });
});
