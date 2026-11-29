import { apiRequest } from "@/lib/api/client";
import { getSupabaseClient } from "@/lib/auth/supabase-client";
import { setActiveAccessToken } from "@/lib/auth/provider-adapter";
import { ApiClientError } from "@/lib/api/errors";
import type { ApiSingleResponse } from "@/lib/api/types";
import type { KomtingApplication, UserProfile } from "@/types/domain";

export interface RegistrationStatus {
  profile: UserProfile;
  application: KomtingApplication | null;
}
export async function candidateRequest<T>(
  path: string,
  options: Parameters<typeof apiRequest>[1] = {}
): Promise<T> {
  const client = getSupabaseClient();
  const { data } = client ? await client.auth.getSession() : { data: { session: null } };
  if (!data.session)
    throw new ApiClientError({
      status: 401,
      code: "AUTH_REQUIRED",
      message: "Login untuk melanjutkan pendaftaran.",
    });
  setActiveAccessToken(data.session.access_token);
  return apiRequest<T>(`/komting/registration${path}`, options);
}
export const komtingRegistration = {
  status: () => candidateRequest<ApiSingleResponse<RegistrationStatus>>(""),
  provision: (fullName: string) =>
    candidateRequest<ApiSingleResponse<RegistrationStatus>>("/profile", {
      method: "POST",
      body: { full_name: fullName },
    }),
  classes: (page: number) =>
    candidateRequest<ApiSingleResponse<{ items: { id: string; name: string }[]; total: number }>>(
      "/classes",
      { query: { page, page_size: 100 } }
    ),
  submit: (formData: FormData) =>
    candidateRequest<
      ApiSingleResponse<{ application_id: string; status: string; submitted_at: string }>
    >("/application", { method: "POST", formData }),
};
