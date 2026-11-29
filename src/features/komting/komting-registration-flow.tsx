"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/auth/supabase-client";
import { mapSupabaseAuthError } from "@/lib/auth/supabase-adapter";
import { normalizeUnknownError } from "@/lib/api/errors";
import { komtingRegistration, type RegistrationStatus } from "@/services/api/komting-registration";
import { RegisterApplicationForm } from "./register-application-form";
import { isMockMode } from "@/services";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/feedback/alert";

export function KomtingRegistrationFlow() {
  return isMockMode ? <RegisterApplicationForm /> : <RealRegistrationFlow />;
}
function RealRegistrationFlow() {
  const [stage, setStage] = useState<
    "loading" | "auth" | "verify" | "profile" | "application" | "status"
  >("loading");
  const [signup, setSignup] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [state, setState] = useState<RegistrationStatus | null>(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function load(resubmit = false) {
    const client = getSupabaseClient();
    const session = client ? (await client.auth.getSession()).data.session : null;
    if (!session) {
      setStage("auth");
      return;
    }
    // Server verifies identity and confirmation; the browser check is UX only.
    if (!session.user.email_confirmed_at) {
      setStage("verify");
      return;
    }
    let result: RegistrationStatus;
    try {
      result = (await komtingRegistration.status()).data;
    } catch (e) {
      const failure = normalizeUnknownError(e);
      if (failure.code === "FORBIDDEN") {
        setStage("profile");
        return;
      }
      throw e;
    }
    setState(result);
    setName(result.profile.full_name);
    setEmail(result.profile.email);
    if (result.application && !resubmit) {
      setStage("status");
      return;
    }
    const all: { id: string; name: string }[] = [];
    for (let page = 1; ; page++) {
      const list = (await komtingRegistration.classes(page)).data;
      all.push(...list.items);
      if (all.length >= list.total || list.items.length === 0) break;
    }
    setClasses(all);
    setStage("application");
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      void load().catch((e) => {
        setError(normalizeUnknownError(e).message);
        setStage("auth");
      });
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const client = getSupabaseClient();
      if (!client) throw new Error("Supabase belum dikonfigurasi.");
      if (stage === "profile") await komtingRegistration.provision(name);
      else {
        const credentials = { email: email.trim().toLowerCase(), password };
        if (signup) {
          const result = await client.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: `${window.location.origin}/verify-email` },
          });
          if (result.error) throw mapSupabaseAuthError(result.error);
          setPassword("");
          setStage("verify");
          return;
        }
        const result = await client.auth.signInWithPassword(credentials);
        if (result.error) throw mapSupabaseAuthError(result.error);
      }
      setPassword("");
      await load();
    } catch (e) {
      setPassword("");
      setError(normalizeUnknownError(e).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (stage === "application" && state)
    return (
      <div className="grid gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <RegisterApplicationForm
          initialName={name}
          initialEmail={email}
          classes={classes}
          statusHref="/register"
          submit={komtingRegistration.submit}
        />
        <Button
          variant="outline"
          onClick={() => {
            void load().catch((e) => setError(normalizeUnknownError(e).message));
          }}
        >
          Periksa status pengajuan
        </Button>
      </div>
    );
  return (
    <Card className="w-full max-w-xl">
      <CardHeader>
        <CardTitle>Pendaftaran KOMTING</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {stage === "loading" && <p>Memuat pendaftaran...</p>}
        {stage === "verify" && (
          <>
            <p>
              Jika pendaftaran dapat diproses, periksa email dan buka tautan verifikasi. Setelah
              terverifikasi, login di sini untuk melanjutkan.
            </p>
            <Button
              onClick={() => {
                setSignup(false);
                setStage("auth");
              }}
            >
              Email sudah diverifikasi — login
            </Button>
          </>
        )}
        {stage === "status" && (
          <>
            <p>Status pengajuan: {state?.application?.status}</p>
            <p>
              Status akun: {state?.profile.account_status}. Akses booking memerlukan persetujuan
              ADMIN dan penugasan aktif.
            </p>
            <Button
              onClick={() => {
                void load().catch((e) => setError(normalizeUnknownError(e).message));
              }}
            >
              Muat ulang status
            </Button>
            {["REJECTED", "WITHDRAWN", "APPROVED"].includes(state?.application?.status ?? "") && (
              <Button
                variant="outline"
                onClick={() => {
                  void load(true).catch((e) => setError(normalizeUnknownError(e).message));
                }}
              >
                Ajukan kembali jika memenuhi syarat
              </Button>
            )}
            <a href="/login">Login ke aplikasi setelah disetujui</a>
          </>
        )}
        {(stage === "auth" || stage === "profile") && (
          <form onSubmit={handleSubmit} className="grid gap-4">
            {stage === "profile" ? (
              <Input
                id="candidate-name"
                label="Nama lengkap"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            ) : (
              <>
                <Input
                  id="candidate-email"
                  label="Email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <Input
                  id="candidate-password"
                  label="Kata sandi"
                  type="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  minLength={signup ? 12 : 1}
                  maxLength={128}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </>
            )}
            <Button type="submit" disabled={busy}>
              {stage === "profile"
                ? "Buat profil calon KOMTING"
                : signup
                  ? "Daftar dan verifikasi email"
                  : "Login untuk melanjutkan"}
            </Button>
            {stage === "auth" && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setSignup(!signup);
                  setPassword("");
                }}
              >
                {signup ? "Sudah punya akun? Login" : "Belum punya akun? Daftar"}
              </Button>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
