import "server-only";
import crypto from "node:crypto";
import { createClient, type User } from "@supabase/supabase-js";
import { AuthError } from "@/lib/auth/errors";
import type { AuthenticatedUserContext } from "@/lib/auth/types";
import { getPublicSupabaseConfig } from "@/lib/config/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import type { StaffInvitationPayload, StaffProvisioningSummary } from "@/types/domain";

export interface StaffProvisioningOperation extends StaffProvisioningSummary {
  auth_user_id: string;
  actor_user_id: string;
  idempotency_key: string;
  request_hash: string;
  lease_id: string | null;
  lease_until: string | null;
  grant_hash: string | null;
  grant_expires_at: string | null;
}
export type TransitionAction =
  | "reserve"
  | "claim"
  | "auth_ready"
  | "invited"
  | "failed"
  | "accept"
  | "claim_complete"
  | "complete"
  | "release_complete";
export interface ProvisioningRepository {
  transition(
    action: TransitionAction,
    args: {
      actor?: string;
      operation?: string;
      key?: string;
      data?: Record<string, string>;
      lease?: string;
      requestId: string;
    }
  ): Promise<StaffProvisioningOperation>;
  get(id: string): Promise<StaffProvisioningOperation | null>;
  byGrant(hash: string): Promise<StaffProvisioningOperation | null>;
  list(): Promise<StaffProvisioningOperation[]>;
}
export interface InvitationAuthGateway {
  ensure(op: StaffProvisioningOperation): Promise<void>;
  send(op: StaffProvisioningOperation, resend: boolean): Promise<void>;
  verify(
    hash: string,
    type: "invite" | "recovery"
  ): Promise<{ id: string; operationId: string; invited: boolean }>;
  setPassword(op: StaffProvisioningOperation, password: string): Promise<void>;
}
export function staffError(code: string, status = 409): AuthError {
  const messages: Record<string, string> = {
    INVALID_REQUEST: "Nama lengkap, email, atau field permintaan tidak valid.",
    IDEMPOTENCY_KEY_REQUIRED:
      "Idempotency-Key wajib berupa 8–128 karakter huruf, angka, tanda hubung, atau underscore.",
    INVALID_PASSWORD: "Password harus terdiri dari 12–128 karakter.",
    AUTH_UNAVAILABLE: "Layanan undangan belum berhasil. Muat ulang status atau coba lagi.",
    EMAIL_ALREADY_EXISTS: "Email sudah digunakan. Akun yang ada tidak diubah.",
    IDEMPOTENCY_KEY_REUSED: "Idempotency-Key sudah digunakan untuk data berbeda.",
    INVITATION_INVALID:
      "Undangan atau sesi pengaturan password tidak valid atau kedaluwarsa. Minta ADMIN mengirim ulang.",
    IN_PROGRESS: "Operasi masih diproses. Muat ulang status sebelum mencoba kembali.",
    STAFF_PROVISIONING_UNAVAILABLE: "Provisioning STAFF belum tersedia. Hubungi administrator.",
  };
  return new AuthError({
    status,
    code,
    message: messages[code] ?? "Operasi STAFF belum berhasil. Muat ulang status dan coba kembali.",
  });
}
export function mapProvisioningDatabaseError(error: { code?: string; message: string }): never {
  const known = error.message.match(
    /PINJAM_STAFF:(FORBIDDEN|INVALID_REQUEST|IDEMPOTENCY_KEY_REUSED|EMAIL_ALREADY_EXISTS|NOT_FOUND|IN_PROGRESS|INVITATION_INVALID|PROFILE_CONFLICT)/
  )?.[1];
  if (known)
    throw staffError(
      known,
      known === "FORBIDDEN"
        ? 403
        : known === "NOT_FOUND"
          ? 404
          : known === "INVALID_REQUEST"
            ? 400
            : 409
    );
  if (error.code === "23505") throw staffError("EMAIL_ALREADY_EXISTS");
  throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
}
export function createProvisioningRepository(): ProvisioningRepository {
  const db = createSupabaseAdminClient();
  async function one(
    query: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>
  ) {
    const { data, error } = await query;
    if (error) mapProvisioningDatabaseError(error);
    return data as StaffProvisioningOperation | null;
  }
  return {
    async transition(action, args) {
      const row = await one(
        db.rpc("rpc_staff_provisioning", {
          p_action: action,
          p_actor: args.actor,
          p_operation: args.operation,
          p_key: args.key,
          p_data: (args.data ?? {}) as Json,
          p_lease: args.lease,
          p_request_id: args.requestId,
        })
      );
      if (!row) throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
      return row;
    },
    get: (id) =>
      one(db.from("staff_provisioning_operations").select("*").eq("id", id).maybeSingle()),
    byGrant: (hash) =>
      one(
        db.from("staff_provisioning_operations").select("*").eq("grant_hash", hash).maybeSingle()
      ),
    async list() {
      const { data, error } = await db
        .from("staff_provisioning_operations")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .limit(50);
      if (error) mapProvisioningDatabaseError(error);
      return data as StaffProvisioningOperation[];
    },
  };
}
export function invitationOrigin(): string {
  const raw = process.env.STAFF_INVITATION_ORIGIN?.trim();
  if (!raw) throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
  }
  if (
    raw !== url.origin ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(
        process.env.NODE_ENV !== "production" &&
        ["localhost", "127.0.0.1"].includes(url.hostname) &&
        url.protocol === "http:"
      ))
  )
    throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
  return url.origin;
}
export function assertInvitationsEnabled() {
  if (process.env.PINJAM_STAFF_INVITATIONS_ENABLED !== "true")
    throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
  invitationOrigin();
}
export function createInvitationAuthGateway(
  deps: {
    admin?: ReturnType<typeof createSupabaseAdminClient>;
    publicClient?: ReturnType<typeof createClient>;
    origin?: () => string;
  } = {}
): InvitationAuthGateway {
  const admin = deps.admin ?? createSupabaseAdminClient();
  const { url, anonKey } = getPublicSupabaseConfig();
  const makePublic = () =>
    deps.publicClient ??
    createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  function owned(user: User, op: StaffProvisioningOperation) {
    if (
      user.id !== op.auth_user_id ||
      user.email?.toLowerCase() !== op.email ||
      user.app_metadata.pinjam_staff_operation !== op.id
    )
      throw staffError("EMAIL_ALREADY_EXISTS");
  }
  async function lookup(op: StaffProvisioningOperation) {
    const { data, error } = await admin.auth.admin.getUserById(op.auth_user_id);
    if (error && error.status !== 404 && error.code !== "user_not_found")
      throw staffError("AUTH_UNAVAILABLE", 503);
    return data?.user ?? null;
  }
  return {
    async ensure(op) {
      const existing = await lookup(op);
      if (existing) {
        owned(existing, op);
        return;
      }
      // A predetermined UUID and server-owned app_metadata allow recovery after
      // createUser succeeded remotely but its response was lost. Never adopt by email.
      const { data, error } = await admin.auth.admin.createUser({
        id: op.auth_user_id,
        email: op.email,
        email_confirm: false,
        password: crypto.randomBytes(48).toString("base64url"),
        app_metadata: { pinjam_staff_operation: op.id },
        user_metadata: { full_name: op.full_name },
      });
      if (error || !data.user) {
        const recovered = await lookup(op);
        if (recovered) {
          owned(recovered, op);
          return;
        }
        throw staffError(
          error?.code === "email_exists" || error?.code === "email_already_exists"
            ? "EMAIL_ALREADY_EXISTS"
            : "AUTH_UNAVAILABLE",
          error?.status === 422 ? 409 : 503
        );
      }
      owned(data.user, op);
    },
    async send(op, resend) {
      const user = await lookup(op);
      if (!user) throw staffError("AUTH_UNAVAILABLE", 503);
      owned(user, op);
      // A timed-out send may already have delivered its email. Don't auto-resend.
      if (user.invited_at && !resend) return;
      const redirectTo = (deps.origin ?? invitationOrigin)() + "/staff/invitation";
      if (user.email_confirmed_at) {
        if (!resend || !user.invited_at) throw staffError("INVITATION_INVALID");
        const { error } = await makePublic().auth.resetPasswordForEmail(op.email, { redirectTo });
        if (error) throw staffError("AUTH_UNAVAILABLE", 503);
      } else {
        const { data, error } = await admin.auth.admin.inviteUserByEmail(op.email, { redirectTo });
        if (error || !data.user) throw staffError("AUTH_UNAVAILABLE", 503);
        owned(data.user, op);
      }
    },
    async verify(hash, type) {
      const { data, error } = await makePublic().auth.verifyOtp({ token_hash: hash, type });
      const user = data.user;
      if (
        error ||
        !user ||
        !user.email_confirmed_at ||
        !user.invited_at ||
        typeof user.app_metadata.pinjam_staff_operation !== "string"
      )
        throw staffError("INVITATION_INVALID", 401);
      return { id: user.id, operationId: user.app_metadata.pinjam_staff_operation, invited: true };
    },
    async setPassword(op, password) {
      const user = await lookup(op);
      if (!user) throw staffError("INVITATION_INVALID", 401);
      owned(user, op);
      if (!user.email_confirmed_at || !user.invited_at) throw staffError("INVITATION_INVALID", 401);
      const { error } = await admin.auth.admin.updateUserById(user.id, { password });
      if (error) throw staffError("AUTH_UNAVAILABLE", 503);
    },
  };
}
export function safeOperation(op: StaffProvisioningOperation): StaffProvisioningSummary {
  return {
    id: op.id,
    user_id: op.user_id,
    full_name: op.full_name,
    email: op.email,
    status: op.status,
    last_error: op.last_error,
    created_at: op.created_at,
    updated_at: op.updated_at,
  };
}
export function validateInvitation(raw: unknown): StaffInvitationPayload {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw staffError("INVALID_REQUEST", 400);
  const record = raw as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["full_name", "email"].includes(key)))
    throw staffError("INVALID_REQUEST", 400);
  const full_name = typeof record.full_name === "string" ? record.full_name.trim() : "";
  const email = typeof record.email === "string" ? record.email.trim().toLowerCase() : "";
  if (
    full_name.length < 2 ||
    full_name.length > 120 ||
    /[\x00-\x1f\x7f]/.test(full_name) ||
    email.length > 254 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(email)
  )
    throw staffError("INVALID_REQUEST", 422);
  return { full_name, email };
}
export function validateStaffAdmin(context: AuthenticatedUserContext) {
  if (context.user.role !== "ADMIN" || context.rawUser.account_status !== "ACTIVE")
    throw staffError("FORBIDDEN", 403);
}
export function grantHash(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}
export async function runProvisioning(
  op: StaffProvisioningOperation,
  actor: string,
  requestId: string,
  repo: ProvisioningRepository,
  auth: InvitationAuthGateway,
  resend = false
) {
  if (
    op.status === "ACTIVE" ||
    (op.status === "ACCEPTED" && !resend) ||
    (op.status === "INVITED" && !resend && !op.last_error)
  )
    return safeOperation(op);
  const lease = crypto.randomUUID();
  op = await repo.transition("claim", {
    actor,
    operation: op.id,
    lease,
    data: { resend: String(resend) },
    requestId,
  });
  // Onboarding can finish between the initial snapshot and the locked claim.
  // Respect the authoritative result before any external Auth/email operation.
  if (op.status === "ACTIVE") return safeOperation(op);
  try {
    await auth.ensure(op);
    if (op.status === "RESERVED")
      op = await repo.transition("auth_ready", { actor, operation: op.id, lease, requestId });
    await auth.send(op, resend);
    op = await repo.transition("invited", { actor, operation: op.id, lease, requestId });
    return safeOperation(op);
  } catch (error) {
    const code =
      error instanceof AuthError && error.code === "EMAIL_ALREADY_EXISTS"
        ? "EMAIL_ALREADY_EXISTS"
        : error instanceof AuthError && error.code === "STAFF_PROVISIONING_UNAVAILABLE"
          ? "DATABASE_UNAVAILABLE"
          : "AUTH_UNAVAILABLE";
    // Best effort only; if DB is unavailable, the lease expires and retry recovers.
    try {
      op = await repo.transition("failed", {
        actor,
        operation: op.id,
        lease,
        data: { error: code },
        requestId,
      });
    } catch {
      throw staffError("STAFF_PROVISIONING_UNAVAILABLE", 503);
    }
    return safeOperation(op);
  }
}
export async function inviteStaff(
  context: AuthenticatedUserContext,
  raw: unknown,
  key: string | null,
  requestId: string,
  repo: ProvisioningRepository,
  auth: InvitationAuthGateway
) {
  validateStaffAdmin(context);
  const payload = validateInvitation(raw);
  if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key))
    throw staffError("IDEMPOTENCY_KEY_REQUIRED", 400);
  const op = await repo.transition("reserve", {
    actor: context.user.id,
    key,
    data: { ...payload, request_hash: grantHash(JSON.stringify(payload)) },
    requestId,
  });
  return runProvisioning(op, context.user.id, requestId, repo, auth);
}
export async function acceptStaffInvitation(
  hash: string,
  type: "invite" | "recovery",
  requestId: string,
  repo: ProvisioningRepository,
  auth: InvitationAuthGateway
) {
  if (!/^[A-Za-z0-9_-]{20,2048}$/.test(hash)) throw staffError("INVITATION_INVALID", 401);
  const verified = await auth.verify(hash, type);
  const op = await repo.get(verified.operationId);
  if (
    !verified.invited ||
    !op ||
    op.auth_user_id !== verified.id ||
    !["AUTH_READY", "INVITED", "ACCEPTED"].includes(op.status)
  )
    throw staffError("INVITATION_INVALID", 401);
  const grant = crypto.randomBytes(32).toString("base64url");
  await repo.transition("accept", {
    operation: op.id,
    data: { auth_user_id: verified.id, grant_hash: grantHash(grant) },
    requestId,
  });
  return grant;
}
export async function onboardingOperation(grant: string, repo: ProvisioningRepository) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(grant)) throw staffError("INVITATION_INVALID", 401);
  const op = await repo.byGrant(grantHash(grant));
  if (
    !op ||
    !op.grant_expires_at ||
    Date.parse(op.grant_expires_at) <= Date.now() ||
    !["ACCEPTED", "ACTIVE"].includes(op.status)
  )
    throw staffError("INVITATION_INVALID", 401);
  return op;
}
export async function completeStaffOnboarding(
  grant: string,
  password: unknown,
  requestId: string,
  repo: ProvisioningRepository,
  auth: InvitationAuthGateway
) {
  if (typeof password !== "string" || password.length < 12 || password.length > 128)
    throw staffError("INVALID_PASSWORD", 422);
  let op = await onboardingOperation(grant, repo);
  const lease = crypto.randomUUID();
  op = await repo.transition("claim_complete", {
    operation: op.id,
    lease,
    data: { grant_hash: grantHash(grant) },
    requestId,
  });
  if (op.status === "ACTIVE") return;
  try {
    await auth.setPassword(op, password);
  } catch {
    try {
      await repo.transition("release_complete", {
        operation: op.id,
        lease,
        data: { grant_hash: grantHash(grant) },
        requestId,
      });
    } catch {
      /* leave pending; lease expires */
    }
    throw staffError("AUTH_UNAVAILABLE", 503);
  }
  // Only this transaction activates the pending STAFF AND writes its audit.
  await repo.transition("complete", {
    operation: op.id,
    lease,
    data: { grant_hash: grantHash(grant) },
    requestId,
  });
}
