import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminStaffManagementView } from "@/features/admin/admin-staff-management-view";
import { ApiClientError } from "@/lib/api/errors";

const listStaff = vi.fn();
vi.mock("@/services", () => ({
  isMockMode: false,
  services: { admin: { listStaff: (...args: unknown[]) => listStaff(...args), listStaffProvisioning: async () => ({ data: [], meta: { request_id: "req_ops" } }) } },
}));
const staff = {
  id: "staff-1",
  full_name: "Petugas Lab",
  email: "staff@example.test",
  role: "STAFF",
  account_status: "ACTIVE",
  created_at: "2026-11-28T00:00:00Z",
  updated_at: "2026-11-28T00:00:00Z",
};
const response = (rows = [staff], page = 1, total = rows.length) => ({
  data: rows,
  meta: {
    request_id: "req_staff",
    pagination: { page, page_size: 20, total_items: total, total_pages: Math.ceil(total / 20) },
  },
});

describe("AdminStaffManagementView Phase A", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listStaff.mockResolvedValue(response());
  });
  it("shows loading then safe staff table without mutation controls", async () => {
    render(<AdminStaffManagementView />);
    expect(screen.getAllByText("Memuat Daftar STAFF...").length).toBeGreaterThan(0);
    expect(await screen.findByText("Petugas Lab")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Daftar akun STAFF" })).toBeInTheDocument();
    expect(screen.getByText("staff@example.test")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /buat akun|simpan|aktifkan|nonaktifkan|ubah role/i })
    ).not.toBeInTheDocument();
    expect(listStaff).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, page_size: 20, sort_by: "created_at", sort_order: "desc" })
    );
  });
  it("searches only on submit and resets search, status and sorting", async () => {
    const user = userEvent.setup();
    render(<AdminStaffManagementView />);
    await screen.findByText("Petugas Lab");
    await user.type(screen.getByLabelText("Cari Nama atau Email"), "Petugas");
    expect(listStaff).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cari" }));
    await waitFor(() =>
      expect(listStaff).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "Petugas", page: 1 })
      )
    );
    await user.selectOptions(screen.getByLabelText("Filter Status"), "INACTIVE");
    await waitFor(() =>
      expect(listStaff).toHaveBeenLastCalledWith(expect.objectContaining({ status: "INACTIVE" }))
    );
    await user.selectOptions(screen.getByLabelText("Urutkan Berdasarkan"), "email");
    await user.selectOptions(screen.getByLabelText("Arah Urutan"), "asc");
    await waitFor(() =>
      expect(listStaff).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort_by: "email", sort_order: "asc" })
      )
    );
    await user.click(screen.getByRole("button", { name: "Reset Filter" }));
    await waitFor(() =>
      expect(listStaff).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: undefined,
          status: undefined,
          sort_by: "created_at",
          sort_order: "desc",
          page: 1,
        })
      )
    );
  });
  it("paginates and returns to first page when a filter changes", async () => {
    const user = userEvent.setup();
    listStaff.mockImplementation((params) => Promise.resolve(response([staff], params.page, 21)));
    render(<AdminStaffManagementView />);
    await screen.findByText("Petugas Lab");
    expect(screen.getByRole("button", { name: "Sebelumnya" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Berikutnya" }));
    await waitFor(() =>
      expect(listStaff).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    );
    expect(await screen.findByText(/Halaman 2 dari 2/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Berikutnya" })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Filter Status"), "ACTIVE");
    await waitFor(() =>
      expect(listStaff).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, status: "ACTIVE" })
      )
    );
  });
  it("shows empty state", async () => {
    listStaff.mockResolvedValue(response([]));
    render(<AdminStaffManagementView />);
    expect(await screen.findByText("Tidak Ada Akun STAFF")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
  it("shows safe errors and retries", async () => {
    const user = userEvent.setup();
    listStaff.mockRejectedValueOnce(
      new ApiClientError({
        status: 500,
        code: "DATABASE_ERROR",
        message: "Gagal memuat daftar akun STAFF.",
      })
    );
    render(<AdminStaffManagementView />);
    expect(await screen.findByText("Gagal Memuat Daftar STAFF")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Coba Lagi" }));
    expect(await screen.findByText("Petugas Lab")).toBeInTheDocument();
    expect(listStaff).toHaveBeenCalledTimes(2);
  });
});
