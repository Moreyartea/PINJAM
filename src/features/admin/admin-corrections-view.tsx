"use client";

import { useRef, useState, type FormEvent } from "react";
import { Alert } from "@/components/feedback/alert";
import { LoadingState } from "@/components/feedback/loading-state";
import { PageHeader } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError, normalizeUnknownError } from "@/lib/api/errors";
import { createIdempotencyKey } from "@/lib/utils/idempotency";
import { isMockMode, services } from "@/services";
import {
  correctionFields,
  type CorrectionContext,
  type CorrectionField,
  type CorrectionPayload,
  type CorrectionResult,
} from "@/types/transaction-corrections";

const labels: Record<CorrectionField, string> = {
  representative_name: "Nama perwakilan pickup",
  return_representative_name: "Nama perwakilan pengembalian",
  "return_inspections.note": "Catatan inspeksi pengembalian",
};
const restrictions: Record<string, string> = {
  PICKUP_REPRESENTATIVE_REQUIRED: "Pickup harus diterima oleh perwakilan.",
  RETURNED_REPRESENTATIVE_REQUIRED: "Loan harus sudah dikembalikan oleh perwakilan.",
  RETURNED_INSPECTION_REQUIRED: "Loan harus sudah dikembalikan dan memiliki inspeksi.",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Attempt = { loanId: string; payload: CorrectionPayload; key: string };
type Errors = { id?: string; value?: string; reason?: string; field?: string };
const displayValue = (value: string | null) => (value === null ? "(kosong / null)" : value);
const validText = (value: string) => !value.includes("\0") && value.isWellFormed();

export function AdminCorrectionsView() {
  const [loanId, setLoanId] = useState("");
  const [context, setContext] = useState<CorrectionContext | null>(null);
  const [selected, setSelected] = useState<CorrectionField | "">("");
  const [newValue, setNewValue] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [result, setResult] = useState<CorrectionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [review, setReview] = useState<CorrectionPayload | null>(null);
  const [pending, setPending] = useState<Attempt | null>(null);
  const [reconciled, setReconciled] = useState(false);
  const reading = useRef(false);
  const submitting = useRef(false);
  // Retain the exact request on ambiguous outcomes; never silently mint a new key.
  const attemptRef = useRef<Attempt | null>(null);
  const field = context?.fields.find((item) => item.field === selected);
  const busy = loading || saving;

  async function loadContext(id: string) {
    if (reading.current) return;
    reading.current = true;
    setLoading(true);
    setStale(true);
    setError(null);
    setReconciled(false);
    try {
      const response = await services.admin.getCorrectionContext(id);
      const data = response.data;
      // Fail closed if the response cannot be bound to the requested loan/allowlist.
      if (
        !data ||
        data.transaction_id?.toLowerCase() !== id.toLowerCase() ||
        data.entity_type !== "LOAN" ||
        !Array.isArray(data.fields) ||
        data.fields.length !== correctionFields.length ||
        new Set(data.fields.map((item) => item.field)).size !== correctionFields.length ||
        data.fields.some((item) => !correctionFields.includes(item.field))
      ) {
        throw new ApiClientError({ status: 502, code: "INVALID_RESPONSE" });
      }
      setContext(data);
      setStale(false);
      setReconciled(true);
      if (!attemptRef.current) {
        const first = data.fields.find((item) => item.eligible === true);
        setSelected(first?.field ?? "");
        setNewValue(first?.value ?? "");
        setReason("");
        setErrors({});
      }
    } catch (err) {
      setError(normalizeUnknownError(err));
    } finally {
      reading.current = false;
      setLoading(false);
    }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || reading.current || pending) return;
    const id = loanId.trim();
    if (!uuid.test(id)) {
      setErrors({ id: "Masukkan UUID loan yang valid, bukan ID booking." });
      return;
    }
    setLoanId(id);
    setErrors({});
    setContext(null);
    setResult(null);
    void loadContext(id);
  }

  function prepare(event: FormEvent) {
    event.preventDefault();
    if (busy || submitting.current || stale || !context) return;
    if (pending) {
      if (reconciled) setReview(pending.payload);
      return;
    }
    const next: Errors = {};
    const value = newValue.trim() || null;
    const cleanReason = reason.trim();
    if (!field || field.eligible !== true || !correctionFields.includes(field.field))
      next.field = "Pilih field yang diizinkan backend.";
    const maxLength = selected === "return_inspections.note" ? 2000 : 255;
    if (
      !validText(newValue) ||
      (value !== null && Array.from(value).length > maxLength) ||
      (selected !== "return_inspections.note" && value === null)
    )
      next.value =
        selected === "return_inspections.note"
          ? "Catatan maksimal 2000 karakter; boleh dikosongkan."
          : "Nama wajib diisi, maksimal 255 karakter.";
    if (field && value === field.value) next.value = "Nilai baru harus berbeda dari nilai lama.";
    if (
      !validText(reason) ||
      Array.from(cleanReason).length < 10 ||
      Array.from(cleanReason).length > 1000
    )
      next.reason = "Alasan wajib berisi 10–1000 karakter setelah spasi tepi dihapus.";
    setErrors(next);
    if (Object.keys(next).length || !field) return;
    setReview({
      reason: cleanReason,
      correction: {
        field: field.field,
        expected_value: field.value,
        new_value: value,
      },
    });
  }

  async function confirm() {
    if (submitting.current || reading.current || !review || !context || stale) return;
    submitting.current = true;
    setSaving(true);
    setError(null);
    setResult(null);
    const attempt = attemptRef.current ?? {
      loanId: context.transaction_id,
      payload: review,
      key: createIdempotencyKey(),
    };
    attemptRef.current = attempt;
    try {
      const response = await services.admin.correctTransaction(
        attempt.loanId,
        attempt.payload,
        attempt.key
      );
      if (!response.data?.audit_log_id || response.data.transaction_id !== attempt.loanId) {
        throw new ApiClientError({ status: 502, code: "INVALID_RESPONSE" });
      }
      setResult(response.data);
      attemptRef.current = null;
      setPending(null);
      setReview(null);
      setStale(true);
      // GET errors are separate from a successful POST; never repeat the mutation here.
      await loadContext(attempt.loanId);
    } catch (err) {
      const normalized = normalizeUnknownError(err);
      setError(normalized);
      setReview(null);
      setStale(true);
      setReconciled(false);
      if (
        normalized.status === 0 ||
        normalized.status >= 500 ||
        normalized.code === "TRANSACTION_CONFLICT"
      ) {
        setPending(attempt);
      } else {
        attemptRef.current = null;
        setPending(null);
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const canEdit = !busy && !stale && !pending && !review;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Koreksi Transaksi"
        description="Koreksi metadata loan oleh ADMIN dengan alasan dan audit; status transaksi tidak diubah."
        actions={isMockMode ? <Badge tone="warning">DATA SIMULASI DEV</Badge> : undefined}
      />
      <Alert title="Batas koreksi" tone="info">
        Hanya nama perwakilan pickup, nama perwakilan pengembalian, dan catatan inspeksi sesuai
        eligibility backend. ID transaksi adalah UUID loan, bukan booking. Setiap perubahan
        memerlukan konfirmasi.
      </Alert>
      <form onSubmit={search} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Input
          id="correction-loan"
          label="ID transaksi (UUID loan)"
          value={loanId}
          error={errors.id}
          wrapperClassName="flex-1"
          disabled={busy || !!pending || !!review}
          required
          onChange={(event) => {
            setLoanId(event.target.value);
            setContext(null);
            setResult(null);
            setError(null);
            setErrors({});
          }}
        />
        <Button type="submit" disabled={busy || !!pending || !!review}>
          Cari Transaksi
        </Button>
      </form>
      {loading && <LoadingState title="Memuat konteks koreksi..." rows={2} />}
      {result && (
        <Alert tone="success" title="Koreksi berhasil">
          <p>
            {labels[result.field]}: {displayValue(result.before)} → {displayValue(result.after)}
          </p>
          <p className="break-all">ID audit: {result.audit_log_id}</p>
        </Alert>
      )}
      {error && (
        <Alert tone="danger" title="Permintaan koreksi gagal">
          <p>{error.message}</p>
          <p>
            HTTP {error.status || "jaringan"} · {error.code}
          </p>
          {error.requestId && <p className="break-all">Referensi: {error.requestId}</p>}
          {error.status === 401 && <p>Silakan login kembali melalui halaman Login.</p>}
          {error.status === 403 && <p>Pastikan akun ADMIN masih aktif dan memiliki izin.</p>}
          {error.status === 409 && (
            <p>
              Tidak ada pengiriman ulang otomatis. Muat ulang konteks dan periksa nilai terbaru.
            </p>
          )}
        </Alert>
      )}
      {pending && (
        <Alert tone="warning" title="Hasil permintaan perlu diperiksa">
          <p>
            Jangan tutup halaman ini. Payload dan key dipertahankan di memori. Muat ulang konteks
            terlebih dahulu; setelah diperiksa, Anda dapat mengirim ulang permintaan yang sama
            secara manual.
          </p>
          <p className="break-all">Referensi idempotency: {pending.key}</p>
        </Alert>
      )}
      {loanId && uuid.test(loanId.trim()) && (
        <Button
          variant="outline"
          disabled={busy || !!review}
          onClick={() => void loadContext(pending?.loanId ?? loanId.trim())}
        >
          Muat Ulang Konteks
        </Button>
      )}
      {context && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Ringkasan transaksi</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 break-words">
              <dl>
                <dt>ID loan</dt>
                <dd>{context.transaction_id}</dd>
                <dt>ID booking</dt>
                <dd>{context.booking_id}</dd>
                <dt>Status loan</dt>
                <dd>{context.loan_status}</dd>
              </dl>
              <ul className="space-y-2">
                {context.fields.map((item) => (
                  <li key={item.field}>
                    <strong>{labels[item.field]}</strong>:{" "}
                    {item.eligible === true ? "Dapat dikoreksi" : "Tidak dapat dikoreksi"}
                    {item.restriction && (
                      <span>
                        {" "}
                        — {restrictions[item.restriction] ?? "Periksa syarat koreksi pada backend."}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Form koreksi</CardTitle>
            </CardHeader>
            <CardContent>
              {stale && <p role="status">Konteks perlu dimuat ulang sebelum koreksi berikutnya.</p>}
              {!context.fields.some((item) => item.eligible === true) && (
                <p>Tidak ada field yang dapat dikoreksi.</p>
              )}
              <form onSubmit={prepare} noValidate className="space-y-4">
                <fieldset disabled={!canEdit} className="space-y-4">
                  <legend className="sr-only">Data koreksi transaksi</legend>
                  <Select
                    id="correction-field"
                    label="Field koreksi"
                    value={selected}
                    error={errors.field}
                    placeholder="Pilih field"
                    required
                    options={context.fields.map((item) => ({
                      value: item.field,
                      label: labels[item.field],
                      disabled: item.eligible !== true,
                    }))}
                    onChange={(event) => {
                      const next = context.fields.find(
                        (item) => item.field === event.target.value && item.eligible === true
                      );
                      if (next) {
                        setSelected(next.field);
                        setNewValue(next.value ?? "");
                        setErrors({});
                      }
                    }}
                  />
                  <Textarea
                    id="correction-old"
                    label="Nilai lama (expected_value)"
                    readOnly
                    value={field?.value ?? ""}
                    hint={
                      field?.value === null
                        ? "Nilai tersimpan adalah null."
                        : "Nilai asli dikirim tanpa trim sebagai expected_value."
                    }
                  />
                  <Textarea
                    id="correction-new"
                    label="Nilai baru"
                    value={newValue}
                    error={errors.value}
                    hint={
                      selected === "return_inspections.note"
                        ? "Maksimal 2000 karakter. Kosong disimpan sebagai null."
                        : "Nama wajib diisi, maksimal 255 karakter."
                    }
                    onChange={(event) => setNewValue(event.target.value)}
                  />
                  <Textarea
                    id="correction-reason"
                    label="Alasan koreksi"
                    value={reason}
                    required
                    error={errors.reason}
                    hint="10–1000 karakter. Alasan dicatat pada audit."
                    onChange={(event) => setReason(event.target.value)}
                  />
                </fieldset>
                <Button
                  type="submit"
                  disabled={
                    busy || stale || !!review || (pending ? !reconciled : field?.eligible !== true)
                  }
                >
                  {pending ? "Tinjau Pengiriman Ulang yang Sama" : "Tinjau Koreksi"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </>
      )}
      <ConfirmDialog
        open={review !== null}
        onClose={() => {
          if (!submitting.current) setReview(null);
        }}
        onConfirm={confirm}
        title="Konfirmasi koreksi transaksi"
        description="Periksa nilai dan alasan. Perubahan akan menambahkan audit baru."
        confirmLabel="Konfirmasi dan Simpan"
        isConfirming={saving}
      >
        {review && (
          <dl className="space-y-2 break-words">
            <dt>Field</dt>
            <dd>{labels[review.correction.field]}</dd>
            <dt>Sebelum</dt>
            <dd>{displayValue(review.correction.expected_value)}</dd>
            <dt>Sesudah</dt>
            <dd>{displayValue(review.correction.new_value)}</dd>
            <dt>Alasan</dt>
            <dd>{review.reason}</dd>
          </dl>
        )}
      </ConfirmDialog>
    </div>
  );
}
