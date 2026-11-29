"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { normalizeUnknownError } from "@/lib/api/errors";
import { Alert } from "@/components/feedback/alert";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// Token is transported in the URL fragment (never sent in an HTTP request URL).
// Strip it before any API call. No token is persisted in local/session storage.
export function StaffInvitationView() {
  const started = useRef(false);
  const lock = useRef(false);
  const [state, setState] = useState<"loading" | "ready" | "done" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const tokenHash = fragment.get("token_hash");
    const type = fragment.get("type");
    window.history.replaceState(null, "", window.location.pathname);
    async function prepare() {
      try {
        if (tokenHash) {
          if (type !== "invite" && type !== "recovery") throw Error("Jenis undangan tidak valid.");
          await apiRequest("/staff-onboarding/accept", {
            method: "POST",
            body: { token_hash: tokenHash, type },
          });
        }
        const result = await apiRequest<{ data: { ready: boolean; completed: boolean } }>(
          "/staff-onboarding/status"
        );
        if (result.data.completed) setState("done");
        else if (result.data.ready) setState("ready");
        else throw Error("Undangan belum siap.");
      } catch (err) {
        setError(normalizeUnknownError(err).message);
        setState("error");
      }
    }
    void prepare();
  }, []);
  async function complete() {
    if (lock.current) return;
    setError(null);
    if (password.length < 12 || password.length > 128 || password !== confirmation) {
      setError("Gunakan password 12–128 karakter dan konfirmasi yang sama.");
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      await apiRequest("/staff-onboarding/complete", { method: "POST", body: { password } });
      setPassword("");
      setConfirmation("");
      setState("done");
    } catch (err) {
      setError(normalizeUnknownError(err).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <CardTitle>Pengaturan Akun STAFF</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {state === "loading" && <LoadingState title="Memeriksa Undangan..." rows={1} />}
        {error && (
          <Alert tone="danger" title="Onboarding Belum Berhasil">
            {error}
          </Alert>
        )}
        {state === "error" && (
          <p>
            Minta ADMIN mengirim ulang undangan jika tautan kedaluwarsa. Jika sebelumnya sudah
            menerima undangan, buka kembali halaman ini untuk mencoba sesi yang masih berlaku.
          </p>
        )}
        {state === "ready" && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void complete();
            }}
          >
            <p>Akses operasional tersedia setelah password tersimpan dan aktivasi berhasil.</p>
            <Input
              id="staff-password"
              label="Password Baru"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={12}
              maxLength={128}
              required
              disabled={busy}
            />
            <Input
              id="staff-password-confirm"
              label="Konfirmasi Password"
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              minLength={12}
              maxLength={128}
              required
              disabled={busy}
            />
            <Button type="submit" isLoading={busy} loadingText="Menyelesaikan Onboarding...">
              Simpan Password dan Selesaikan
            </Button>
          </form>
        )}
        {state === "done" && (
          <>
            <Alert tone="success" title="Akun STAFF Siap">
              Password dan aktivasi berhasil. Silakan login untuk mengakses operasional STAFF.
            </Alert>
            <Link href="/login">
              <Button>Ke Halaman Login</Button>
            </Link>
          </>
        )}
      </CardContent>
    </Card>
  );
}
