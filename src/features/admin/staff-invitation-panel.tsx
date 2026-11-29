"use client";
import { useRef, useState } from "react";
import { Alert } from "@/components/feedback/alert";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { Dialog, ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAsyncQuery } from "@/hooks/use-async-query";
import { normalizeUnknownError } from "@/lib/api/errors";
import { createIdempotencyKey } from "@/lib/utils/idempotency";
import { services, isMockMode } from "@/services";
import type { StaffProvisioningSummary } from "@/types/domain";

const labels = {
  RESERVED: "Menunggu provisioning",
  AUTH_READY: "Menyiapkan undangan",
  INVITED: "Undangan dikirim",
  ACCEPTED: "Menunggu password dan aktivasi",
  ACTIVE: "Onboarding selesai",
};
export function StaffInvitationPanel({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resend, setResend] = useState<StaffProvisioningSummary | null>(null);
  const operations = useAsyncQuery(() => services.admin.listStaffProvisioning(), []);
  const refresh = () => {
    operations.reload();
    onChanged();
  };
  async function send() {
    if (lock.current) return;
    setError(null);
    const payload = { full_name: name.trim(), email: email.trim().toLowerCase() };
    if (
      payload.full_name.length < 2 ||
      payload.full_name.length > 120 ||
      payload.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)
    ) {
      setError("Isi nama lengkap 2–120 karakter dan email yang valid.");
      return;
    }
    const encoded = JSON.stringify(payload);
    if (attempt.current?.payload !== encoded)
      attempt.current = { payload: encoded, key: createIdempotencyKey() };
    lock.current = true;
    setBusy(true);
    try {
      const result = await services.admin.inviteStaff(payload, attempt.current!.key);
      setNotice(
        result.data.last_error
          ? "Akun masih pending. Periksa status provisioning dan gunakan Coba Proses Lagi."
          : `${labels[result.data.status]}. STAFF belum memperoleh akses sebelum onboarding selesai.`
      );
      setOpen(false);
      refresh();
    } catch (err) {
      setError(normalizeUnknownError(err).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function retry(op: StaffProvisioningSummary, sendAgain: boolean) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await services.admin.retryStaffProvisioning(op.id, sendAgain);
      setNotice(
        result.data.last_error
          ? "Proses belum selesai. Muat ulang status sebelum mencoba lagi."
          : labels[result.data.status]
      );
      setResend(null);
      refresh();
    } catch (err) {
      setError(normalizeUnknownError(err).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3" aria-label="Undangan STAFF">
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            setOpen(true);
            setError(null);
          }}
          disabled={isMockMode}
        >
          Undang STAFF
        </Button>
        <Button variant="outline" onClick={refresh} disabled={busy}>
          Refresh Status Undangan
        </Button>
      </div>
      {isMockMode && (
        <Alert tone="info" title="Mode Simulasi">
          Pengiriman undangan tersedia setelah integrasi backend dikonfigurasi.
        </Alert>
      )}
      {notice && (
        <Alert tone="info" title="Status Undangan">
          {notice}
        </Alert>
      )}
      {error && !open && (
        <Alert tone="danger" title="Undangan Belum Berhasil">
          {error}
        </Alert>
      )}
      {operations.loading && <LoadingState title="Memuat Status Undangan..." rows={1} />}
      {!operations.loading && operations.error && (
        <ErrorState
          title="Status Undangan Belum Tersedia"
          message={operations.error.message}
          onRetry={operations.reload}
        />
      )}
      {!operations.loading && !operations.error && operations.data?.data.length === 0 && (
        <p className="text-sm">Belum ada operasi undangan STAFF.</p>
      )}
      {operations.data && operations.data.data.length > 0 && (
        <div className="overflow-x-auto nb-border rounded-[var(--radius-md)]">
          <table className="w-full text-sm">
            <caption className="p-3 text-left font-bold">Status 50 undangan terbaru</caption>
            <thead>
              <tr>
                <th scope="col" className="p-3 text-left">
                  Email
                </th>
                <th scope="col" className="p-3 text-left">
                  Status
                </th>
                <th scope="col" className="p-3 text-left">
                  Tindakan
                </th>
              </tr>
            </thead>
            <tbody>
              {operations.data.data.map((op) => (
                <tr key={op.id} className="border-t">
                  <td className="p-3">{op.email}</td>
                  <td className="p-3">
                    {labels[op.status]}
                    {op.last_error && (
                      <span className="block">Perlu pemeriksaan: {op.last_error}</span>
                    )}
                  </td>
                  <td className="p-3">
                    {op.status !== "ACTIVE" && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => retry(op, false)}
                        >
                          Coba Proses Lagi
                        </Button>
                        {["INVITED", "ACCEPTED"].includes(op.status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => setResend(op)}
                          >
                            Kirim Ulang Undangan
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        closeDisabled={busy}
        title="Undang STAFF Baru"
        description="STAFF menerima email dan menetapkan password sendiri. Email akun tidak dapat diubah."
      >
        <form
          className="space-y-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Input
            id="invite-staff-name"
            label="Nama Lengkap STAFF"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            required
            disabled={busy}
          />
          <Input
            id="invite-staff-email"
            label="Email STAFF"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            maxLength={254}
            required
            disabled={busy}
          />
          {error && (
            <Alert tone="danger" title="Undangan Belum Berhasil">
              {error}
            </Alert>
          )}
          <Button type="submit" isLoading={busy} loadingText="Memproses Undangan...">
            Kirim Undangan
          </Button>
        </form>
      </Dialog>
      <ConfirmDialog
        open={Boolean(resend)}
        onClose={() => setResend(null)}
        title="Kirim Ulang Undangan"
        description={`Kirim email baru ke ${resend?.email ?? ""}? Gunakan untuk tautan kedaluwarsa atau sesi onboarding yang hilang.`}
        onConfirm={() => (resend ? retry(resend, true) : undefined)}
        confirmLabel="Ya, Kirim Ulang"
        isConfirming={busy}
      />
    </section>
  );
}
