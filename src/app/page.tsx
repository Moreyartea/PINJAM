"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { normalizeUnknownError, type ApiClientError } from "@/lib/api/errors";
import { useAuth } from "@/lib/auth/auth-context";
import { resolvePostLoginRedirect } from "@/lib/auth/navigation";

export default function HomePage() {
  const router = useRouter();
  const { status, user, error, refreshMe } = useAuth();
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState<ApiClientError | null>(null);

  // A settled provider result supersedes an earlier failed retry.
  const activeRetryError = status === "loading" || status === "error" ? retryError : null;

  useEffect(() => {
    // Wait for the existing AuthProvider; a network error must never log a user out.
    if (status === "loading" || status === "error" || isRetrying || activeRetryError) return;

    const target =
      status === "authenticated" && user
        ? resolvePostLoginRedirect(user.role, null, user.account_status)
        : "/login";
    router.replace(target);
  }, [status, user, router, isRetrying, activeRetryError]);

  const retry = async () => {
    setRetryError(null);
    setIsRetrying(true);
    try {
      await refreshMe();
    } catch (failure) {
      // refreshMe can reject while recovering the provider session, before profile loading.
      setRetryError(normalizeUnknownError(failure));
    } finally {
      setIsRetrying(false);
    }
  };

  const showError = !isRetrying && (status === "error" || activeRetryError !== null);
  const failure = activeRetryError ?? error;

  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center p-4 bg-[var(--color-bg)]"
    >
      <div className="w-full max-w-md">
        {showError ? (
          <ErrorState
            title="Gagal Memuat Sesi"
            message={failure?.message ?? "Tidak dapat memuat sesi Anda. Silakan coba lagi."}
            errorCode={failure?.code}
            onRetry={() => void retry()}
          />
        ) : (
          <LoadingState
            title={isRetrying ? "Mencoba kembali..." : "Memeriksa sesi pengguna..."}
            description="Mohon tunggu sebentar."
            rows={2}
          />
        )}
      </div>
    </main>
  );
}
