import "server-only";
import { AuthError, toSafeAuthErrorResponse } from "@/lib/auth/errors";
import { extractBearerToken, type AuthClientLike } from "@/lib/auth/session";
import { createSupabaseBearerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseAuthUserRepository, mapPublicUserToProfile } from "@/lib/auth/sync-user";
import type { AuthenticatedUserContext, SupabaseAuthIdentity } from "@/lib/auth/types";
import type { PublicUserRow } from "@/lib/supabase/database.types";
import { createRequestId, jsonSuccess } from "@/lib/http/response";
import { createCatalogRepository, parseCatalogQuery } from "@/lib/admin/catalog-service";
import {
  createSupabaseKomtingWorkflowRepository,
  getMyKomtingApplication,
  submitKomtingApplication,
  type KomtingServiceDeps,
} from "./komting-service";

export function registrationError(code: string, status = 400): never {
  throw new AuthError({
    code,
    status,
    message:
      (
        {
          EMAIL_NOT_VERIFIED: "Verifikasi email diperlukan sebelum mendaftar.",
          AUTH_REQUIRED: "Login dengan akun yang emailnya telah diverifikasi.",
          FORBIDDEN: "Identitas tidak memenuhi syarat registrasi KOMTING.",
          ACCOUNT_NOT_ACTIVE: "Status akun tidak mengizinkan registrasi.",
          TRANSACTION_SERVICE_UNAVAILABLE: "Layanan registrasi belum tersedia.",
        } as Record<string, string>
      )[code] ?? "Permintaan registrasi tidak valid.",
  });
}

export interface RegistrationRepository {
  find(authId: string): Promise<PublicUserRow | null>;
  provision(authId: string, fullName: string, requestId: string): Promise<PublicUserRow>;
}
export function createRegistrationRepository(): RegistrationRepository {
  const admin = createSupabaseAdminClient();
  return {
    find: (id) => createSupabaseAuthUserRepository().findByAuthProviderUserId(id),
    async provision(authId, fullName, requestId) {
      const { data, error } = await admin
        .rpc("rpc_komting_registration_profile", {
          p_auth: authId,
          p_name: fullName,
          p_request: requestId,
        })
        .abortSignal(AbortSignal.timeout(15000));
      if (error) {
        for (const code of ["EMAIL_NOT_VERIFIED", "FORBIDDEN", "ACCOUNT_NOT_ACTIVE"])
          if (error.message.includes(`PINJAM_ERR:${code}`)) registrationError(code, 403);
        registrationError("TRANSACTION_SERVICE_UNAVAILABLE", 503);
      }
      if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.id !== "string")
        registrationError("TRANSACTION_SERVICE_UNAVAILABLE", 503);
      return data as unknown as PublicUserRow;
    },
  };
}

export interface RegistrationDeps {
  bearer?: (token: string) => Pick<AuthClientLike, "auth">;
  repository?: RegistrationRepository;
  workflow?: KomtingServiceDeps;
  catalog?: ReturnType<typeof createCatalogRepository>;
}

export async function verifiedRegistrationIdentity(
  request: Request,
  deps: RegistrationDeps = {}
): Promise<SupabaseAuthIdentity> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) registrationError("AUTH_REQUIRED", 401);
  const { data, error } = await (deps.bearer ?? createSupabaseBearerClient)(token).auth.getUser(
    token
  );
  if (
    error ||
    !data.user ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.user.id)
  )
    registrationError("AUTH_REQUIRED", 401);
  if (!data.user.email_confirmed_at || !data.user.email)
    registrationError("EMAIL_NOT_VERIFIED", 403);
  return data.user;
}

export function candidateContext(
  identity: SupabaseAuthIdentity,
  row: PublicUserRow | null
): AuthenticatedUserContext {
  if (
    !row ||
    row.auth_provider_user_id !== identity.id ||
    row.role !== "KOMTING" ||
    row.email.trim().toLowerCase() !== identity.email?.trim().toLowerCase()
  )
    registrationError("FORBIDDEN", 403);
  if (!["ACTIVE", "PENDING_VERIFICATION"].includes(row.account_status))
    registrationError("ACCOUNT_NOT_ACTIVE", 403);
  return {
    authUserId: identity.id,
    rawUser: row,
    user: mapPublicUserToProfile(row, null),
    komtingAssignment: null,
  };
}

export async function registrationHandler(
  request: Request,
  action: "profile" | "status" | "classes" | "application",
  deps: RegistrationDeps = {}
): Promise<Response> {
  const id = createRequestId();
  let response: Response;
  try {
    const url = new URL(request.url);
    if (action !== "classes" && url.search) registrationError("INVALID_REQUEST");
    if (request.method === "POST" && request.headers.get("origin") !== url.origin)
      registrationError("FORBIDDEN", 403);
    const identity = await verifiedRegistrationIdentity(request, deps);
    const repo = deps.repository ?? createRegistrationRepository();
    let row: PublicUserRow | null;
    if (action === "profile") {
      if (!request.headers.get("content-type")?.startsWith("application/json"))
        registrationError("INVALID_REQUEST");
      const text = await request.text();
      if (new TextEncoder().encode(text).length > 2048) registrationError("INVALID_REQUEST");
      const body: unknown = JSON.parse(text);
      if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !("full_name" in body) ||
        typeof body.full_name !== "string"
      )
        registrationError("INVALID_REQUEST");
      const name = body.full_name.trim();
      if (
        name.length < 2 ||
        name.length > 120 ||
        !name.isWellFormed() ||
        /[\u0000-\u001f\u007f]/.test(name)
      )
        registrationError("INVALID_REQUEST");
      row = await repo.provision(identity.id, name, id);
    } else row = await repo.find(identity.id);
    const context = candidateContext(identity, row);
    if (action === "classes") {
      if (url.searchParams.has("status")) registrationError("INVALID_REQUEST");
      url.searchParams.set("status", "ACTIVE");
      const result = await (deps.catalog ?? createCatalogRepository()).list(
        "classes",
        parseCatalogQuery("classes", url.href)
      );
      response = jsonSuccess(result, { requestId: id });
    } else if (action === "application") {
      if (!request.headers.get("content-type")?.startsWith("multipart/form-data"))
        registrationError("INVALID_REQUEST");
      const form = await request.formData();
      const allowed = ["full_name", "email", "student_id", "class_name", "identity_photo"];
      for (const key of form.keys())
        if (!allowed.includes(key) || form.getAll(key).length !== 1)
          registrationError("INVALID_REQUEST");
      // Reuse all existing validation, private Storage and ambiguous-commit handling.
      response = jsonSuccess(
        await submitKomtingApplication(
          context,
          form,
          id,
          deps.workflow ?? {
            repository: createSupabaseKomtingWorkflowRepository(
              undefined,
              "rpc_komting_registration_application"
            ),
          }
        ),
        { status: 201, requestId: id }
      );
    } else {
      let application = null;
      if (action === "status") {
        try {
          application = await getMyKomtingApplication(context, deps.workflow);
        } catch (e) {
          if (!(e instanceof AuthError && e.status === 404)) throw e;
        }
      }
      response = jsonSuccess({ profile: context.user, application }, { requestId: id });
    }
  } catch (error) {
    response = toSafeAuthErrorResponse(
      error instanceof SyntaxError
        ? new AuthError({ status: 400, code: "INVALID_REQUEST", message: "JSON tidak valid." })
        : error,
      id
    );
  }
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
