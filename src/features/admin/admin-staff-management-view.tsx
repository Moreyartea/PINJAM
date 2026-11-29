"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/app-shell";
import { StaffInvitationPanel } from "@/features/admin/staff-invitation-panel";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAsyncQuery } from "@/hooks/use-async-query";
import { formatJakartaDateTime } from "@/lib/utils/date";
import { isMockMode, services } from "@/services";
import type { AdminStaffListQuery } from "@/types/domain";

export function AdminStaffManagementView() {
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sortBy, setSortBy] = useState<NonNullable<AdminStaffListQuery["sort_by"]>>("created_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useAsyncQuery(
    () =>
      services.admin.listStaff({
        search: search || undefined,
        status: (status || undefined) as AdminStaffListQuery["status"],
        sort_by: sortBy,
        sort_order: sortOrder,
        page,
        page_size: 20,
      }),
    [search, status, sortBy, sortOrder, page]
  );
  const rows = data?.data ?? [];
  const pagination = data?.meta.pagination;
  const reset = () => {
    setSearchDraft("");
    setSearch("");
    setStatus("");
    setSortBy("created_at");
    setSortOrder("desc");
    setPage(1);
    reload();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Akun STAFF"
        description="Daftar akun petugas operasional dan status akun."
        actions={isMockMode ? <Badge tone="warning">DATA SIMULASI DEV</Badge> : undefined}
      />
      <StaffInvitationPanel onChanged={reload} />
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setSearch(searchDraft.trim());
          reload();
        }}
      >
        <Input
          id="staff-search"
          label="Cari Nama atau Email"
          value={searchDraft}
          maxLength={120}
          onChange={(event) => setSearchDraft(event.target.value)}
        />
        <Select
          id="staff-status"
          label="Filter Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
            reload();
          }}
          options={[
            { value: "", label: "Semua Status" },
            { value: "ACTIVE", label: "ACTIVE" },
            { value: "INACTIVE", label: "INACTIVE" },
            { value: "PENDING_VERIFICATION", label: "PENDING_VERIFICATION" },
            { value: "REJECTED", label: "REJECTED" },
          ]}
        />
        <Select
          id="staff-sort"
          label="Urutkan Berdasarkan"
          value={sortBy}
          onChange={(event) => {
            setSortBy(event.target.value as typeof sortBy);
            setPage(1);
            reload();
          }}
          options={[
            { value: "created_at", label: "Tanggal Dibuat" },
            { value: "full_name", label: "Nama" },
            { value: "email", label: "Email" },
            { value: "account_status", label: "Status" },
          ]}
        />
        <Select
          id="staff-order"
          label="Arah Urutan"
          value={sortOrder}
          onChange={(event) => {
            setSortOrder(event.target.value as typeof sortOrder);
            setPage(1);
            reload();
          }}
          options={[
            { value: "desc", label: "Menurun" },
            { value: "asc", label: "Menaik" },
          ]}
        />
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" disabled={loading}>
            Cari
          </Button>
          <Button type="button" variant="outline" onClick={reset}>
            Reset Filter
          </Button>
          <Button type="button" variant="outline" onClick={reload} disabled={loading}>
            Muat Ulang
          </Button>
        </div>
      </form>
      {loading && <LoadingState title="Memuat Daftar STAFF..." rows={4} />}
      {!loading && error && (
        <ErrorState
          title="Gagal Memuat Daftar STAFF"
          message={error.message}
          errorCode={error.code}
          onRetry={reload}
        />
      )}
      {!loading && !error && rows.length === 0 && (
        <EmptyState
          title="Tidak Ada Akun STAFF"
          description="Tidak ada akun yang sesuai dengan pencarian dan filter."
        />
      )}
      {!loading && !error && rows.length > 0 && (
        <div className="overflow-x-auto nb-border rounded-[var(--radius-md)] bg-[var(--color-surface)]">
          <table className="w-full text-sm">
            <caption className="sr-only">Daftar akun STAFF</caption>
            <thead className="bg-[var(--color-bg)]">
              <tr>
                {["Nama", "Email", "Role", "Status", "Dibuat", "Diperbarui"].map((label) => (
                  <th key={label} scope="col" className="p-3 text-left">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="p-3 font-bold">{row.full_name}</td>
                  <td className="p-3">{row.email}</td>
                  <td className="p-3">{row.role}</td>
                  <td className="p-3">
                    <StatusBadge status={row.account_status} />
                  </td>
                  <td className="p-3 whitespace-nowrap">{formatJakartaDateTime(row.created_at)}</td>
                  <td className="p-3 whitespace-nowrap">{formatJakartaDateTime(row.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && pagination && pagination.total_pages > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Halaman {pagination.page} dari {pagination.total_pages} · {pagination.total_items} akun
          </span>
          <Button
            variant="outline"
            disabled={page <= 1}
            onClick={() => {
              setPage(page - 1);
              reload();
            }}
          >
            Sebelumnya
          </Button>
          <Button
            variant="outline"
            disabled={page >= pagination.total_pages}
            onClick={() => {
              setPage(page + 1);
              reload();
            }}
          >
            Berikutnya
          </Button>
        </div>
      )}
    </div>
  );
}
