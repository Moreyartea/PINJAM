import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAssignmentsView } from "@/features/admin/admin-assignments-view";
import { ApiClientError } from "@/lib/api/errors";
import type {
  AdminKomtingAssignmentDetail,
  AdminKomtingAssignmentListItem,
} from "@/types/domain";

const listAssignmentsMock = vi.fn();
const getAssignmentDetailMock = vi.fn();
const deactivateAssignmentMock = vi.fn();

vi.mock("@/services", () => ({
  isMockMode: true,
  services: {
    application: {
      listAssignments: (...args: unknown[]) => listAssignmentsMock(...args),
      getAssignmentDetail: (...args: unknown[]) => getAssignmentDetailMock(...args),
      deactivateAssignment: (...args: unknown[]) => deactivateAssignmentMock(...args),
    },
  },
}));

const sampleAssignments: AdminKomtingAssignmentListItem[] = [
  {
    id: "assign-1",
    user_id: "user-1",
    user_name: "Keegan Mahasiswa",
    user_email: "keegan@student.unhas.ac.id",
    student_id: "D121211001",
    class_name: "IF-01",
    status: "ACTIVE",
    started_at: "2026-11-20T09:00:00Z",
    ended_at: null,
    end_reason: null,
    active_loans_count: 1,
    active_bookings_count: 0,
    created_at: "2026-11-20T09:00:00Z",
  },
  {
    id: "assign-2",
    user_id: "user-2",
    user_name: "Mantan Komting",
    user_email: "mantan@student.unhas.ac.id",
    student_id: null,
    class_name: "IF-02",
    status: "INACTIVE",
    started_at: "2026-10-01T08:00:00Z",
    ended_at: "2026-11-15T10:00:00Z",
    end_reason: "Lulus",
    active_loans_count: 0,
    active_bookings_count: 0,
    created_at: "2026-10-01T08:00:00Z",
  },
];

const sampleDetail: AdminKomtingAssignmentDetail = {
  id: "assign-1",
  class_name: "IF-01",
  status: "ACTIVE",
  started_at: "2026-11-20T09:00:00Z",
  ended_at: null,
  end_reason: null,
  user: {
    id: "user-1",
    full_name: "Keegan Mahasiswa",
    email: "keegan@student.unhas.ac.id",
    student_id: "D121211001",
    role: "KOMTING",
    account_status: "ACTIVE",
  },
  created_by: { id: "admin-1", full_name: "Administrator Utama" },
  ended_by: null,
  active_loans: [
    {
      id: "loan-1",
      asset_code: "PRJ-CONC-001",
      projector_name: "Epson EB-X400",
      borrowed_at: "2026-11-27T08:30:00Z",
      due_at: "2026-11-27T16:00:00Z",
      status: "ACTIVE",
    },
  ],
  active_bookings: [],
  class_history: [
    {
      id: "assign-1",
      user_id: "user-1",
      user_name: "Keegan Mahasiswa",
      status: "ACTIVE",
      started_at: "2026-11-20T09:00:00Z",
      ended_at: null,
      end_reason: null,
    },
    {
      id: "assign-prev",
      user_id: "user-prev",
      user_name: "Komting Sebelumnya",
      status: "REPLACED",
      started_at: "2026-02-01T08:00:00Z",
      ended_at: "2026-11-20T09:00:00Z",
      end_reason: "Pergantian semester",
    },
  ],
  created_at: "2026-11-20T09:00:00Z",
  updated_at: "2026-11-20T09:00:00Z",
};

describe("AdminAssignmentsView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listAssignmentsMock.mockResolvedValue({
      data: sampleAssignments,
      meta: {
        request_id: "req_test_1",
        pagination: {
          page: 1,
          page_size: 10,
          total_items: 2,
          total_pages: 1,
        },
      },
    });
    getAssignmentDetailMock.mockResolvedValue({
      data: sampleDetail,
      meta: { request_id: "req_detail_1" },
    });
  });

  it("renders assignment list table with data, badges, and action buttons", async () => {
    render(<AdminAssignmentsView />);

    expect(screen.getByText("Manajemen Assignment Komting")).toBeInTheDocument();
    expect(await screen.findByText("Keegan Mahasiswa")).toBeInTheDocument();
    expect(screen.getByText("IF-01")).toBeInTheDocument();
    expect(screen.getByText("D121211001")).toBeInTheDocument();
    expect(screen.getByText("AKTIF")).toBeInTheDocument();

    // Check inactive item with null NIM shows "-"
    expect(screen.getByText("Mantan Komting")).toBeInTheDocument();
    expect(screen.getByText("IF-02")).toBeInTheDocument();
    expect(screen.getByText("-")).toBeInTheDocument();
    expect(screen.getByText("NONAKTIF")).toBeInTheDocument();

    // Only ACTIVE row has "Nonaktifkan" button
    const deactivateButtons = screen.getAllByRole("button", { name: "Nonaktifkan" });
    expect(deactivateButtons).toHaveLength(1);

    // Both rows have "Detail" button
    const detailButtons = screen.getAllByRole("button", { name: "Detail" });
    expect(detailButtons).toHaveLength(2);
  });

  it("handles filter status change and class filter input", async () => {
    const user = userEvent.setup();
    render(<AdminAssignmentsView />);

    await screen.findByText("Keegan Mahasiswa");

    const statusSelect = screen.getByLabelText("Filter Status");
    await user.selectOptions(statusSelect, "ACTIVE");

    await waitFor(() => {
      expect(listAssignmentsMock).toHaveBeenCalledWith(
        expect.objectContaining({ status: "ACTIVE" })
      );
    });

    const classInput = screen.getByLabelText("Filter Nama Kelas");
    await user.type(classInput, "IF-01");

    await waitFor(() => {
      expect(listAssignmentsMock).toHaveBeenCalledWith(
        expect.objectContaining({ class_name: "IF-01" })
      );
    });
  });

  it("opens assignment detail modal and displays full student, loan, and history info", async () => {
    const user = userEvent.setup();
    render(<AdminAssignmentsView />);

    const detailButtons = await screen.findAllByRole("button", { name: "Detail" });
    await user.click(detailButtons[0]!);

    expect(getAssignmentDetailMock).toHaveBeenCalledWith("assign-1");
    expect(
      await screen.findByText("Detail Penugasan Komting Kelas IF-01")
    ).toBeInTheDocument();
    expect(screen.getAllByText("D121211001").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("keegan@student.unhas.ac.id").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("PRJ-CONC-001")).toBeInTheDocument();
    expect(screen.getByText("Epson EB-X400")).toBeInTheDocument();
    expect(
      screen.getByText("Riwayat Suksesi Komting Kelas IF-01")
    ).toBeInTheDocument();
    expect(screen.getByText("Komting Sebelumnya")).toBeInTheDocument();

    // Close detail modal
    await user.click(screen.getByRole("button", { name: "Tutup" }));
    await waitFor(() => {
      expect(
        screen.queryByText("Detail Penugasan Komting Kelas IF-01")
      ).not.toBeInTheDocument();
    });
  });

  it("opens contextual deactivation modal from table row and requires reason", async () => {
    const user = userEvent.setup();
    render(<AdminAssignmentsView />);

    const deactivateButton = await screen.findByRole("button", { name: "Nonaktifkan" });
    await user.click(deactivateButton);

    expect(
      await screen.findByText("Nonaktifkan Komting Kelas IF-01")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Booking yang belum diambil \(CONFIRMED\) akan/i)
    ).toBeInTheDocument();

    // Attempt submit with empty reason
    const confirmBtn = screen.getByRole("button", { name: "Ya, Nonaktifkan Penugasan" });
    await user.click(confirmBtn);

    expect(
      screen.getByText("Alasan penonaktifan penugasan wajib diisi.")
    ).toBeInTheDocument();
    expect(deactivateAssignmentMock).not.toHaveBeenCalled();
  });

  it("successfully deactivates assignment and refreshes table", async () => {
    const user = userEvent.setup();
    deactivateAssignmentMock.mockResolvedValueOnce({
      data: { success: true },
      meta: { request_id: "req_deact_success" },
    });

    render(<AdminAssignmentsView />);

    const deactivateButton = await screen.findByRole("button", { name: "Nonaktifkan" });
    await user.click(deactivateButton);

    expect(
      await screen.findByText("Nonaktifkan Komting Kelas IF-01")
    ).toBeInTheDocument();

    const reasonInput = await screen.findByLabelText(/Alasan Penonaktifan/i);
    await user.type(reasonInput, "Pergantian kepengurusan kelas semester genap");

    const confirmBtn = screen.getByRole("button", { name: "Ya, Nonaktifkan Penugasan" });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(deactivateAssignmentMock).toHaveBeenCalledWith("assign-1", {
        reason: "Pergantian kepengurusan kelas semester genap",
      });
    });

    expect(
      await screen.findByText(/berhasil dinonaktifkan/i)
    ).toBeInTheDocument();
  });

  it("renders empty state when no assignments exist", async () => {
    listAssignmentsMock.mockResolvedValueOnce({
      data: [],
      meta: {
        request_id: "req_empty",
        pagination: { page: 1, page_size: 10, total_items: 0, total_pages: 0 },
      },
    });

    render(<AdminAssignmentsView />);

    expect(
      await screen.findByText("Tidak Ada Data Penugasan Komting")
    ).toBeInTheDocument();
  });

  it("renders error state when query fails and allows retry", async () => {
    listAssignmentsMock.mockRejectedValueOnce(
      new ApiClientError({ status: 500, code: "DATABASE_ERROR", message: "Koneksi terputus" })
    );

    render(<AdminAssignmentsView />);

    expect(
      await screen.findByText("Gagal Memuat Penugasan Komting")
    ).toBeInTheDocument();
    expect(screen.getByText("Koneksi terputus")).toBeInTheDocument();

    const retryBtn = screen.getByRole("button", { name: "Coba Lagi" });
    expect(retryBtn).toBeInTheDocument();
  });
});
