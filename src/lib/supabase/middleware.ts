import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicSupabaseConfig, isValidHttpUrl } from "@/lib/config/env";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Refreshes Supabase SSR auth cookies safely in Next.js middleware without
 * bypassing server-side role/account_status validation on API routes.
 */
export async function updateSupabaseSessionWithIdentity(
  request: NextRequest
): Promise<{ response: NextResponse; authId: string | null; authRateLimited?: boolean }> {
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const rawAnon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    "";

  // Allow baseline static/mock pages to render if Supabase env is not yet configured.
  if (!isValidHttpUrl(rawUrl) || !rawAnon) {
    return { response, authId: null };
  }

  const { url, anonKey } = getPublicSupabaseConfig();
  let mutableResponse = response;
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    if (!match) return { response, authId: null };
    const client = createClient<Database>(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const result = await client.auth.getUser(match[1]).catch(() => null);
    return {
      response,
      authId: result && !result.error ? (result.data.user?.id ?? null) : null,
      authRateLimited: result?.error?.status === 429,
    };
  }

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }

        mutableResponse = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });

        for (const { name, value, options } of cookiesToSet) {
          mutableResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  // Calling getUser() validates/refreshes the token with Supabase Auth server.
  const result = await supabase.auth.getUser().catch(() => null);

  return {
    response: mutableResponse,
    authId: result && !result.error ? (result.data.user?.id ?? null) : null,
    authRateLimited: result?.error?.status === 429,
  };
}

export async function updateSupabaseSession(request: NextRequest): Promise<NextResponse> {
  return (await updateSupabaseSessionWithIdentity(request)).response;
}
