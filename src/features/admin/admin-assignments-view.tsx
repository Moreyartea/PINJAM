"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Alert } from "@/components/feedback/alert";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { PageHeader } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAsyncQuery } from "@/hooks/use-async-query";
import { normalizeUnknownError } from "@/lib/api/errors";
import { formatJakartaDateTime } from "@/lib/utils/date";
import { isMockMode, services } from "@/services";
import type {
  AdminKomtingAssignmentDetail,
  AdminKomtingAssignmentListItem,
  AssignmentStatus,
} from "@/types/domain";

type AssignmentStatusFilter = "ALL" | AssignmentStatus;

const ASSIGNMENT_STATUS_OPTIONS = [
  { value: "ALL", label: "Semua Status" },
  { value: "ACTIVE", label: "ACTIVE — Sedang Aktif" },
  { value: "INACTIVE", label: "INACTIVE — Nonaktif" },
  { value: "REPLACED", label: "REPLACED — Telah Digantikan" },
];

export function AdminAssignmentsView() {
  // Query Filters & Pagination
  const [statusFilter, setStatusFilter] = useState<AssignmentStatusFilter>("ALL");
  const [classFilter, setClassFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Global Alerts
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Detail Modal State
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<AdminKomtingAssignmentDetail | null>(null);

  // Deactivate Contextual Modal State
  const [deactivateTarget, setDeactivateTarget] =
    useState<AdminKomtingAssignmentListItem | null>(null);
  const [deactivateReason, setDeactivateReason] = useState("");
  const [deactivateFieldError, setDeactivateFieldError] = useState<string | null>(null);
  const [deactivateSubmitting, setDeactivateSubmitting] = useState(false);

  // Load Assignments Query
  const fetchAssignments = useCallback(
    () =>
      services.application.listAssignments({
        page,
        page_size: pageSize,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        class_name: classFilter.trim() || undefined,
        search: search.trim() || undefined,
      }),
    [page, pageSize, statusFilter, classFilter, search]
  );

  const { data, loading, error, reload } = useAsyncQuery(fetchAssignments, [
    fetchAssignments,
  ]);

  const assignments = data?.data ?? [];
  const pagination = data?.meta.pagination ?? null;

  // Open Detail Modal
  const handleOpenDetail = async (assignmentId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailData(null);

    try {
      const response = await services.application.getAssignmentDetail(assignmentId);
      setDetailData(response.data);
    } catch (err) {
      setDetailError(normalizeUnknownError(err).message);
    } finally {
      setDetailLoading(false);
    }
  };

  // Open Deactivate Dialog from row or detail modal
  const handleOpenDeactivate = (item: AdminKomtingAssignmentListItem) => {
    setDeactivateTarget(item);
    setDeactivateReason("");
    setDeactivateFieldError(null);
  };

  // Execute Deactivate
  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;

    const trimmedReason = deactivateReason.trim();
    if (!trimmedReason) {
      setDeactivateFieldError("Alasan penonaktifan penugasan wajib diisi.");
      return;
    }

    setDeactivateSubmitting(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      await services.application.deactivateAssignment(deactivateTarget.id, {
        reason: trimmedReason,
      });

      const className = deactivateTarget.class_name;
      const userName = deactivateTarget.user_name;

      setDeactivateTarget(null);
      setDeactivateReason("");
      setActionSuccess(
        `Penugasan Komting kelas ${className} (${userName}) berhasil dinonaktifkan. Booking belum diambil dibatalkan dan tercatat pada audit log.`
      );

      // If detail modal was open for this assignment, reload detail as well
      if (detailData && detailData.id === deactivateTarget.id) {
        handleOpenDetail(deactivateTarget.id);
      }

      await reload();
    } catch (err) {
      setActionError(normalizeUnknownError(err).message);
    } finally {
      setDeactivateSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Assignment Komting"
        description="Daftar, pemeriksaan detail, dan penonaktifan penugasan Ketua Tingkat (Komting) aktif per kelas oleh ADMIN."
        actions={
          <>
            <Badge tone="success" symbol="✓">
              KONTRAK RESMI AKTIF
            </Badge>
            {isMockMode && (
              <Badge tone="warning" symbol="!">
                DATA SIMULASI DEV
              </Badge>
            )}
            <Link href="/admin">
              <Button variant="outline" size="sm">
                Kembali ke Dashboard
              </Button>
            </Link>
          </>
        }
      />

      {actionSuccess && (
        <Alert tone="success" title="Operasi Berhasil">
          {actionSuccess}
        </Alert>
      )}

      {actionError && (
        <Alert tone="danger" title="Operasi Gagal">
          {actionError}
        </Alert>
      )}

      {/* Filter & Search Toolbar */}
      <Card>
        <CardContent className="pt-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <div>
              <Select
                id="assignment-status-filter"
                label="Filter Status"
                value={statusFilter}
                options={ASSIGNMENT_STATUS_OPTIONS}
                onChange={(e) => {
                  setStatusFilter(e.target.value as AssignmentStatusFilter);
                  setPage(1);
                }}
              />
            </div>

            <div>
              <Input
                id="assignment-class-filter"
                label="Filter Nama Kelas"
                placeholder="Contoh: IF-01"
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div>
              <Input
                id="assignment-search-input"
                label="Pencarian Bebas"
                placeholder="Nama, email, atau kelas..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setStatusFilter("ALL");
                  setClassFilter("");
                  setSearch("");
                  setPage(1);
                }}
              >
                Reset Filter
              </Button>
              <Button
                variant="primary"
                className="w-full"
                onClick={reload}
                disabled={loading}
              >
                Muat Ulang
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Data Section */}
      {loading ? (
        <LoadingState title="Memuat daftar penugasan komting..." />
      ) : error ? (
        <ErrorState
          title="Gagal Memuat Penugasan Komting"
          message={error.message}
          onRetry={reload}
        />
      ) : assignments.length === 0 ? (
        <EmptyState
          title="Tidak Ada Data Penugasan Komting"
          description={
            statusFilter !== "ALL" || classFilter || search
              ? "Tidak ada penugasan yang cocok dengan filter atau kata kunci pencarian yang dipilih."
              : "Belum ada penugasan komting yang terdaftar di basis data."
          }
          action={
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/applications">
                <Button variant="primary" size="sm">
                  Buka Pengajuan Komting
                </Button>
              </Link>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatusFilter("ALL");
                  setClassFilter("");
                  setSearch("");
                  setPage(1);
                }}
              >
                Reset Filter
              </Button>
            </div>
          }
        />
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Daftar Penugasan Komting</CardTitle>
                <CardDescription>
                  Menampilkan {assignments.length} penugasan pada halaman {page} dari{" "}
                  {pagination?.total_pages ?? 1} (Total: {pagination?.total_items ?? 0})
                </CardDescription>
              </div>
              <Link href="/admin/applications">
                <Button variant="outline" size="sm">
                  Kelola Pengajuan &amp; Pergantian
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table
                className="w-full text-left text-sm"
                data-testid="admin-assignments-table"
              >
                <thead className="bg-[var(--color-bg-subtle)] border-y border-[var(--color-border)] text-xs font-semibold uppercase text-[var(--color-muted)]">
                  <tr>
                    <th className="px-4 py-3">Kelas</th>
                    <th className="px-4 py-3">Komting</th>
                    <th className="px-4 py-3">NIM</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Periode Penugasan</th>
                    <th className="px-4 py-3">Beban Aktif</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {assignments.map((item) => {
                    const isActive = item.status === "ACTIVE";
                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-[var(--color-bg-subtle)] transition-colors"
                      >
                        <td className="px-4 py-3 font-bold">
                          <span className="inline-block px-2.5 py-1 rounded bg-[var(--color-bg)] border border-[var(--color-border)] text-sm">
                            {item.class_name}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{item.user_name}</div>
                          <div className="text-xs text-[var(--color-muted)]">
                            {item.user_email}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {item.student_id ? item.student_id : "-"}
                        </td>
                        <td className="px-4 py-3">
                          {item.status === "ACTIVE" ? (
                            <Badge tone="success" symbol="✓">
                              AKTIF
                            </Badge>
                          ) : item.status === "REPLACED" ? (
                            <Badge tone="warning">DIGANTIKAN</Badge>
                          ) : (
                            <Badge tone="secondary">NONAKTIF</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs space-y-0.5">
                          <div>
                            Mulai:{" "}
                            <span className="font-medium">
                              {formatJakartaDateTime(item.started_at)}
                            </span>
                          </div>
                          {item.ended_at && (
                            <div className="text-[var(--color-muted)]">
                              Selesai: {formatJakartaDateTime(item.ended_at)}
                            </div>
                          )}
                          {item.end_reason && (
                            <div className="text-[11px] text-[var(--color-muted)] italic truncate max-w-xs">
                              &ldquo;{item.end_reason}&rdquo;
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="flex flex-col gap-0.5">
                            <span
                              className={
                                item.active_loans_count > 0
                                  ? "font-bold text-[var(--color-danger)]"
                                  : "text-[var(--color-muted)]"
                              }
                            >
                              {item.active_loans_count} Loan Berjalan
                            </span>
                            <span className="text-[var(--color-muted)]">
                              {item.active_bookings_count} Booking Aktif
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenDetail(item.id)}
                            >
                              Detail
                            </Button>
                            {isActive && (
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => handleOpenDeactivate(item)}
                              >
                                Nonaktifkan
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
          {pagination && pagination.total_pages > 1 && (
            <CardFooter className="flex items-center justify-between border-t border-[var(--color-border)] p-4">
              <div className="text-xs text-[var(--color-muted)]">
                Halaman {pagination.page} dari {pagination.total_pages} (Total:{" "}
                {pagination.total_items} item)
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                >
                  Sebelumnya
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= pagination.total_pages || loading}
                  onClick={() => setPage((prev) => prev + 1)}
                >
                  Selanjutnya
                </Button>
              </div>
            </CardFooter>
          )}
        </Card>
      )}

      {/* Detail Dialog / Modal */}
      <Dialog
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={
          detailData
            ? `Detail Penugasan Komting Kelas ${detailData.class_name}`
            : "Detail Penugasan Komting"
        }
        description="Informasi lengkap mahasiswa penanggung jawab, jadwal penugasan, riwayat kelas, dan pinjaman aktif."
        maxWidthClass="max-w-2xl"
      >
        {detailLoading ? (
          <div className="py-8">
            <LoadingState title="Memuat rincian penugasan..." />
          </div>
        ) : detailError ? (
          <Alert tone="danger" title="Gagal Memuat Detail">
            {detailError}
          </Alert>
        ) : detailData ? (
          <div className="space-y-5 text-sm">
            {/* Header Status & Class */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-[var(--color-bg-subtle)] rounded border border-[var(--color-border)]">
              <div>
                <span className="text-xs uppercase text-[var(--color-muted)] font-semibold block">
                  Kelas Penugasan
                </span>
                <span className="text-lg font-bold">{detailData.class_name}</span>
              </div>
              <div>
                <span className="text-xs uppercase text-[var(--color-muted)] font-semibold block text-right">
                  Status
                </span>
                {detailData.status === "ACTIVE" ? (
                  <Badge tone="success" symbol="✓">
                    AKTIF
                  </Badge>
                ) : detailData.status === "REPLACED" ? (
                  <Badge tone="warning">TELAH DIGANTIKAN</Badge>
                ) : (
                  <Badge tone="secondary">NONAKTIF</Badge>
                )}
              </div>
            </div>

            {/* Profile Mahasiswa */}
            <div className="grid gap-3 sm:grid-cols-2 p-3 border border-[var(--color-border)] rounded">
              <div>
                <span className="text-xs text-[var(--color-muted)] block">Nama Mahasiswa</span>
                <span className="font-semibold">{detailData.user.full_name}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--color-muted)] block">NIM / Student ID</span>
                <span className="font-mono">{detailData.user.student_id ?? "-"}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--color-muted)] block">Email Kontak</span>
                <span>{detailData.user.email}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--color-muted)] block">Status Akun</span>
                <span className="font-medium">{detailData.user.account_status}</span>
              </div>
            </div>

            {/* Waktu & Petugas */}
            <div className="grid gap-3 sm:grid-cols-2 p-3 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded text-xs">
              <div>
                <span className="text-[var(--color-muted)] block">Mulai Bertugas</span>
                <span className="font-medium">
                  {formatJakartaDateTime(detailData.started_at)}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-muted)] block">Berakhir Bertugas</span>
                <span className="font-medium">
                  {detailData.ended_at
                    ? formatJakartaDateTime(detailData.ended_at)
                    : "Masih Berlangsung"}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-muted)] block">Disetujui Oleh (Admin)</span>
                <span>{detailData.created_by?.full_name ?? "-"}</span>
              </div>
              <div>
                <span className="text-[var(--color-muted)] block">Dinonaktifkan Oleh</span>
                <span>{detailData.ended_by?.full_name ?? "-"}</span>
              </div>
              {detailData.end_reason && (
                <div className="sm:col-span-2 pt-1 border-t border-[var(--color-border)]">
                  <span className="text-[var(--color-muted)] block font-semibold">
                    Alasan Penghentian:
                  </span>
                  <p className="italic text-[var(--color-text)]">&ldquo;{detailData.end_reason}&rdquo;</p>
                </div>
              )}
            </div>

            {/* Active Loans Section */}
            <div>
              <h4 className="font-bold text-sm mb-2 flex items-center justify-between">
                <span>Peminjaman Proyektor Berjalan (Active Loans)</span>
                <span className="text-xs font-normal text-[var(--color-muted)]">
                  {detailData.active_loans.length} unit
                </span>
              </h4>
              {detailData.active_loans.length === 0 ? (
                <p className="text-xs text-[var(--color-muted)] p-2 bg-[var(--color-bg-subtle)] rounded border border-[var(--color-border)]">
                  Tidak ada peminjaman proyektor yang sedang aktif untuk mahasiswa ini.
                </p>
              ) : (
                <div className="space-y-2">
                  {detailData.active_loans.map((loan) => (
                    <div
                      key={loan.id}
                      className="p-2 border border-[var(--color-border)] rounded flex justify-between items-center text-xs"
                    >
                      <div>
                        <span className="font-bold">{loan.asset_code}</span> —{" "}
                        <span>{loan.projector_name}</span>
                        <div className="text-[var(--color-muted)]">
                          Batas kembali: {formatJakartaDateTime(loan.due_at)}
                        </div>
                      </div>
                      <Badge tone={loan.status === "OVERDUE" ? "danger" : "accent"}>
                        {loan.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active Bookings Section */}
            {detailData.active_bookings.length > 0 && (
              <div>
                <h4 className="font-bold text-sm mb-2">Booking Menunggu Pengambilan</h4>
                <div className="space-y-1">
                  {detailData.active_bookings.map((booking) => (
                    <div
                      key={booking.id}
                      className="p-2 border border-[var(--color-border)] rounded text-xs flex justify-between items-center"
                    >
                      <span>
                        Tanggal: <strong>{booking.booking_date}</strong>, Jam Mulai:{" "}
                        <strong>{booking.start_time}</strong>
                      </span>
                      <Badge tone="neutral">{booking.status}</Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Class History Timeline */}
            <div>
              <h4 className="font-bold text-sm mb-2">Riwayat Suksesi Komting Kelas {detailData.class_name}</h4>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {detailData.class_history.map((hist) => (
                  <div
                    key={hist.id}
                    className="p-2 bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded text-xs flex justify-between items-center"
                  >
                    <div>
                      <span className="font-semibold">{hist.user_name}</span>
                      <div className="text-[var(--color-muted)] text-[11px]">
                        {formatJakartaDateTime(hist.started_at)} s/d{" "}
                        {hist.ended_at ? formatJakartaDateTime(hist.ended_at) : "Sekarang"}
                        {hist.end_reason ? ` • ${hist.end_reason}` : ""}
                      </div>
                    </div>
                    <Badge
                      tone={
                        hist.status === "ACTIVE"
                          ? "success"
                          : hist.status === "REPLACED"
                          ? "warning"
                          : "secondary"
                      }
                    >
                      {hist.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex justify-between items-center pt-3 border-t border-[var(--color-border)]">
              <div>
                {detailData.status === "ACTIVE" && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      const itemMatch = assignments.find((a) => a.id === detailData.id);
                      if (itemMatch) {
                        handleOpenDeactivate(itemMatch);
                      } else {
                        handleOpenDeactivate({
                          id: detailData.id,
                          user_id: detailData.user.id,
                          user_name: detailData.user.full_name,
                          user_email: detailData.user.email,
                          student_id: detailData.user.student_id,
                          class_name: detailData.class_name,
                          status: detailData.status,
                          started_at: detailData.started_at,
                          ended_at: detailData.ended_at,
                          end_reason: detailData.end_reason,
                          active_loans_count: detailData.active_loans.length,
                          active_bookings_count: detailData.active_bookings.length,
                          created_at: detailData.created_at,
                        });
                      }
                    }}
                  >
                    Nonaktifkan Penugasan Ini
                  </Button>
                )}
              </div>
              <Button variant="outline" size="sm" onClick={() => setDetailOpen(false)}>
                Tutup
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Contextual Deactivation Dialog */}
      <Dialog
        open={Boolean(deactivateTarget)}
        onClose={() => {
          if (!deactivateSubmitting) setDeactivateTarget(null);
        }}
        title={`Nonaktifkan Komting Kelas ${deactivateTarget?.class_name ?? ""}`}
        description={`Pastikan Anda memiliki alasan operasional sebelum menonaktifkan penugasan ${deactivateTarget?.user_name ?? ""}.`}
        maxWidthClass="max-w-lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={deactivateSubmitting}
              onClick={() => setDeactivateTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              disabled={deactivateSubmitting}
              onClick={handleConfirmDeactivate}
            >
              {deactivateSubmitting ? "Memproses..." : "Ya, Nonaktifkan Penugasan"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Alert tone="warning" title="Dampak Penonaktifan (§6.8)">
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>
                Booking yang belum diambil (CONFIRMED) akan <strong>otomatis dibatalkan</strong> oleh server.
              </li>
              <li>
                Loan aktif yang sedang berjalan <strong>tetap berlanjut</strong> sampai proyektor dikembalikan fisik ke loket staf.
              </li>
              <li>
                Mahasiswa bersangkutan tidak dapat melakukan peminjaman baru sampai diangkat kembali menjadi Komting.
              </li>
            </ul>
          </Alert>

          <Textarea
            id="deactivate-assignment-reason"
            label="Alasan Penonaktifan"
            required
            rows={3}
            placeholder="Contoh: Mengundurkan diri, pergantian kepengurusan kelas, atau lulus."
            value={deactivateReason}
            error={deactivateFieldError ?? undefined}
            onChange={(e) => {
              setDeactivateReason(e.target.value);
              if (deactivateFieldError) setDeactivateFieldError(null);
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}
