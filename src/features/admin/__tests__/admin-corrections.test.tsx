import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import AdminCorrectionsPage from "@/app/admin/corrections/page";
import { ApiClientError } from "@/lib/api/errors";
import type { CorrectionContext } from "@/types/transaction-corrections";

const getContext = vi.fn();
const correct = vi.fn();
const roleGuard = vi.fn();
vi.mock("@/services", () => ({
  isMockMode: false,
  services: {
    admin: {
      getCorrectionContext: (...args: unknown[]) => getContext(...args),
      correctTransaction: (...args: unknown[]) => correct(...args),
    },
  },
}));
vi.mock("@/components/auth/role-guard", () => ({
  RoleGuard: ({ allowedRoles, children }: { allowedRoles: string[]; children: ReactNode }) => {
    roleGuard(allowedRoles);
    return <>{children}</>;
  },
}));
vi.mock("@/components/layout/admin-shell", () => ({
  AdminShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const id = "11111111-1111-4111-8111-111111111111";
const booking = "22222222-2222-4222-8222-222222222222";
const context = (): CorrectionContext => ({
  transaction_id: id,
  entity_type: "LOAN",
  booking_id: booking,
  loan_status: "RETURNED",
  fields: [
    {
      field: "representative_name",
      value: "  Nama Lama  ",
      eligible: true,
      restriction: null,
      value_type: "string",
      nullable: false,
      max_length: 255,
    },
    {
      field: "return_representative_name",
      value: null,
      eligible: false,
      restriction: "RETURNED_REPRESENTATIVE_REQUIRED",
      value_type: "string",
      nullable: false,
      max_length: 255,
    },
    {
      field: "return_inspections.note",
      value: null,
      eligible: true,
      restriction: null,
      value_type: "string",
      nullable: true,
      max_length: 2000,
    },
  ],
});
const result = () => ({
  transaction_id: id,
  entity_type: "LOAN",
  field: "representative_name",
  before: "  Nama Lama  ",
  after: "Nama Baru",
  audit_log_id: "audit-test",
});
const failure = (status: number, code: string) =>
  new ApiClientError({ status, code, requestId: "request-test" });
async function lookup() {
  const user = userEvent.setup();
  render(<AdminCorrectionsPage />);
  await user.type(screen.getByLabelText(/ID transaksi/), id);
  await user.click(screen.getByRole("button", { name: "Cari Transaksi" }));
  await screen.findByText("Ringkasan transaksi");
  return user;
}
async function edit() {
  const user = await lookup();
  await user.clear(screen.getByLabelText("Nilai baru"));
  await user.type(screen.getByLabelText("Nilai baru"), "  Nama Baru  ");
  await user.type(screen.getByLabelText(/Alasan koreksi/), "  Memperbaiki salah penulisan nama.  ");
  return user;
}
async function reviewAndConfirm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Konfirmasi dan Simpan" })
  );
}

describe("ADMIN corrections UI", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getContext.mockResolvedValue({ data: context() });
    correct.mockResolvedValue({ data: result() });
  });

  it("renders the page with ADMIN guard and no automatic API calls", () => {
    render(<AdminCorrectionsPage />);
    expect(screen.getByRole("heading", { name: "Koreksi Transaksi" })).toBeInTheDocument();
    expect(roleGuard).toHaveBeenCalledWith(["ADMIN"]);
    expect(screen.queryByText("Modul Koreksi Transaksi Belum Aktif")).not.toBeInTheDocument();
    expect(getContext).not.toHaveBeenCalled();
  });

  it.each(["", "booking-1", "11111111-1111-0111-8111-111111111111"])(
    "rejects invalid transaction ID %s",
    async (value) => {
      const user = userEvent.setup();
      render(<AdminCorrectionsPage />);
      if (value) await user.type(screen.getByLabelText(/ID transaksi/), value);
      await user.click(screen.getByRole("button", { name: "Cari Transaksi" }));
      expect(screen.getByText(/Masukkan UUID loan/)).toBeInTheDocument();
      expect(screen.getByLabelText(/ID transaksi/)).toHaveAttribute("aria-invalid", "true");
      expect(getContext).not.toHaveBeenCalled();
    }
  );

  it("loads context with keyboard, displays status and disabled eligibility", async () => {
    const user = userEvent.setup();
    render(<AdminCorrectionsPage />);
    await user.type(screen.getByLabelText(/ID transaksi/), `  ${id}  {Enter}`);
    await screen.findByText("Ringkasan transaksi");
    expect(getContext).toHaveBeenCalledWith(id);
    expect(screen.getByText(booking)).toBeInTheDocument();
    expect(screen.getByText("RETURNED")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Nama perwakilan pengembalian" })).toBeDisabled();
    expect(screen.getByText(/Loan harus sudah dikembalikan oleh perwakilan/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Nilai lama/)).toHaveValue("  Nama Lama  ");
    expect(screen.getByLabelText(/Nilai lama/)).toHaveAttribute("readonly");
  });

  it.each([400, 401, 403, 404, 409, 422, 500])(
    "shows GET HTTP %s and allows a manual GET retry",
    async (status) => {
      getContext.mockRejectedValueOnce(
        failure(status, status === 401 ? "AUTH_REQUIRED" : "TRANSACTION_NOT_FOUND")
      );
      const user = userEvent.setup();
      render(<AdminCorrectionsPage />);
      await user.type(screen.getByLabelText(/ID transaksi/), id);
      await user.click(screen.getByRole("button", { name: "Cari Transaksi" }));
      expect(await screen.findByText(new RegExp(`HTTP ${status}`))).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Muat Ulang Konteks" }));
      await screen.findByText("Ringkasan transaksi");
      expect(correct).not.toHaveBeenCalled();
    }
  );

  it("fails closed for context belonging to another loan", async () => {
    getContext.mockResolvedValue({ data: { ...context(), transaction_id: booking } });
    const user = userEvent.setup();
    render(<AdminCorrectionsPage />);
    await user.type(screen.getByLabelText(/ID transaksi/), id);
    await user.click(screen.getByRole("button", { name: "Cari Transaksi" }));
    expect(await screen.findByText(/INVALID_RESPONSE/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tinjau Koreksi" })).not.toBeInTheDocument();
  });

  it("offers no mutation if all fields are ineligible", async () => {
    const data = context();
    data.fields = data.fields.map((field) => ({ ...field, eligible: false }));
    getContext.mockResolvedValue({ data });
    await lookup();
    expect(screen.getByText("Tidak ada field yang dapat dikoreksi.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tinjau Koreksi" })).toBeDisabled();
  });

  it("validates mandatory reason and rejects an empty representative name", async () => {
    const user = await lookup();
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    expect(screen.getByText(/Alasan wajib berisi/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Alasan koreksi/)).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(screen.getByLabelText("Nilai baru"), { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    expect(screen.getByText(/Nama wajib diisi/)).toBeInTheDocument();
    expect(correct).not.toHaveBeenCalled();
  });

  it("rejects a new value identical to the stored value", async () => {
    const data = context();
    data.fields[0]!.value = "Nama Lama";
    getContext.mockResolvedValue({ data });
    const user = await lookup();
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    expect(screen.getByText("Nilai baru harus berbeda dari nilai lama.")).toBeInTheDocument();
  });

  it.each(["long-name", "short-reason", "long-reason", "invalid-text"])(
    "validates %s before confirmation",
    async (scenario) => {
      const user = await edit();
      if (scenario === "long-name")
        fireEvent.change(screen.getByLabelText("Nilai baru"), {
          target: { value: "x".repeat(256) },
        });
      if (scenario === "short-reason")
        fireEvent.change(screen.getByLabelText(/Alasan koreksi/), { target: { value: "singkat" } });
      if (scenario === "long-reason")
        fireEvent.change(screen.getByLabelText(/Alasan koreksi/), {
          target: { value: "x".repeat(1001) },
        });
      if (scenario === "invalid-text")
        fireEvent.change(screen.getByLabelText("Nilai baru"), { target: { value: "bad\0name" } });
      await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(correct).not.toHaveBeenCalled();
    }
  );

  it("confirms exact expected_value, normalized payload and key, then refreshes", async () => {
    const user = await edit();
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    expect(screen.getByRole("dialog", { name: "Konfirmasi koreksi transaksi" })).toHaveFocus();
    expect(correct).not.toHaveBeenCalled();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Konfirmasi dan Simpan" })
    );
    expect(await screen.findByText("Koreksi berhasil")).toBeInTheDocument();
    expect(screen.getByText("ID audit: audit-test")).toBeInTheDocument();
    expect(correct).toHaveBeenCalledWith(
      id,
      {
        reason: "Memperbaiki salah penulisan nama.",
        correction: {
          field: "representative_name",
          expected_value: "  Nama Lama  ",
          new_value: "Nama Baru",
        },
      },
      expect.stringMatching(/^[A-Za-z0-9_-]{8,128}$/)
    );
    await waitFor(() => expect(getContext).toHaveBeenCalledTimes(2));
  });

  it("lets the administrator cancel using Escape without sending POST", async () => {
    const user = await edit();
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(correct).not.toHaveBeenCalled();
  });

  it("normalizes empty inspection note to null and counts Unicode code points", async () => {
    const data = context();
    data.fields[2]!.value = "Catatan lama";
    getContext.mockResolvedValue({ data });
    const user = await lookup();
    await user.selectOptions(screen.getByLabelText(/Field koreksi/), "return_inspections.note");
    await user.clear(screen.getByLabelText("Nilai baru"));
    fireEvent.change(screen.getByLabelText(/Alasan koreksi/), {
      target: { value: "😀".repeat(10) },
    });
    await reviewAndConfirm(user);
    await waitFor(() => expect(correct).toHaveBeenCalled());
    expect(correct.mock.calls[0]![1]).toEqual({
      reason: "😀".repeat(10),
      correction: {
        field: "return_inspections.note",
        expected_value: "Catatan lama",
        new_value: null,
      },
    });
  });

  it("rejects inspection notes exceeding 2000 code points", async () => {
    const user = await lookup();
    await user.selectOptions(screen.getByLabelText(/Field koreksi/), "return_inspections.note");
    fireEvent.change(screen.getByLabelText("Nilai baru"), { target: { value: "x".repeat(2001) } });
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    expect(screen.getByText(/Catatan maksimal 2000/)).toBeInTheDocument();
  });

  it("prevents duplicate confirmation and submission while POST is pending", async () => {
    let resolve!: (value: unknown) => void;
    correct.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    const user = await edit();
    await user.click(screen.getByRole("button", { name: "Tinjau Koreksi" }));
    const button = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Konfirmasi dan Simpan",
    });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(correct).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Memproses..." })).toBeDisabled();
    await act(async () => {
      resolve({ data: result() });
    });
  });

  it("handles 409 without retry and requires fresh expected_value and a new intentional correction", async () => {
    correct.mockRejectedValueOnce(failure(409, "CORRECTION_CONFLICT"));
    const user = await edit();
    await reviewAndConfirm(user);
    expect(await screen.findByText(/Tidak ada pengiriman ulang otomatis/)).toBeInTheDocument();
    expect(correct).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Tinjau Koreksi" })).toBeDisabled();
    const latest = context();
    latest.fields[0]!.value = "Nilai terkini";
    getContext.mockResolvedValue({ data: latest });
    await user.click(screen.getByRole("button", { name: "Muat Ulang Konteks" }));
    await waitFor(() => expect(screen.getByLabelText(/Nilai lama/)).toHaveValue("Nilai terkini"));
    expect(correct).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/Alasan koreksi/)).toHaveValue("");
  });

  it.each([400, 401, 403, 404, 422, 500, 503])(
    "reports POST HTTP %s without automatic retry",
    async (status) => {
      correct.mockRejectedValueOnce(
        failure(status, status === 401 ? "AUTH_REQUIRED" : "DATABASE_ERROR")
      );
      const user = await edit();
      await reviewAndConfirm(user);
      expect(await screen.findByText(new RegExp(`HTTP ${status}`))).toBeInTheDocument();
      expect(correct).toHaveBeenCalledTimes(1);
      expect(getContext).toHaveBeenCalledTimes(1);
    }
  );

  it.each(["network", "timeout"])(
    "keeps payload and key on %s, requires GET, then allows only an explicit identical replay",
    async (kind) => {
      correct.mockRejectedValueOnce(
        kind === "timeout" ? new DOMException("timeout", "AbortError") : new TypeError("offline")
      );
      const user = await edit();
      await reviewAndConfirm(user);
      expect(await screen.findByText("Hasil permintaan perlu diperiksa")).toBeInTheDocument();
      const first = correct.mock.calls[0];
      expect(screen.getByLabelText(/ID transaksi/)).toBeDisabled();
      expect(screen.getByLabelText("Nilai baru")).toBeDisabled();
      expect(
        screen.getByRole("button", { name: "Tinjau Pengiriman Ulang yang Sama" })
      ).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Muat Ulang Konteks" }));
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Tinjau Pengiriman Ulang yang Sama" })
        ).toBeEnabled()
      );
      expect(correct).toHaveBeenCalledTimes(1);
      await user.click(screen.getByRole("button", { name: "Tinjau Pengiriman Ulang yang Sama" }));
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Konfirmasi dan Simpan" })
      );
      await screen.findByText("Koreksi berhasil");
      expect(correct.mock.calls[1]).toEqual(first);
    }
  );

  it("keeps successful audit visible if only the subsequent GET fails", async () => {
    getContext
      .mockResolvedValueOnce({ data: context() })
      .mockRejectedValueOnce(failure(500, "DATABASE_ERROR"));
    const user = await edit();
    await reviewAndConfirm(user);
    expect(await screen.findByText("Koreksi berhasil")).toBeInTheDocument();
    expect(await screen.findByText(/HTTP 500/)).toBeInTheDocument();
    expect(correct).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Tinjau Koreksi" })).toBeDisabled();
  });

  it("clears old transaction context when the search ID changes", async () => {
    const user = await lookup();
    await user.clear(screen.getByLabelText(/ID transaksi/));
    expect(screen.queryByText("Ringkasan transaksi")).not.toBeInTheDocument();
    expect(correct).not.toHaveBeenCalled();
  });
});
