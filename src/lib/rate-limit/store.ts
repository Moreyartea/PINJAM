import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { RateScope } from "./policy";
export interface RateDecision {
  allowed: boolean;
  retry_after: number;
}
export interface RateStore {
  consume(scopes: RateScope[], subjectHash: string): Promise<RateDecision>;
}
export function parseRateDecision(data: unknown): RateDecision {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("allowed" in data) ||
    typeof data.allowed !== "boolean" ||
    !("retry_after" in data) ||
    !Number.isSafeInteger(data.retry_after) ||
    Number(data.retry_after) < 0 ||
    (!data.allowed && Number(data.retry_after) < 1) ||
    (data.allowed && data.retry_after !== 0)
  )
    throw Error("Rate limiter unavailable");
  return data as RateDecision;
}
export function createRateStore(client = createSupabaseAdminClient()): RateStore {
  return {
    async consume(scopes, subjectHash) {
      // No retry: a lost response may already have consumed a request allowance.
      const { data, error } = await client
        .rpc("rpc_consume_rate_limits", { p_scopes: scopes, p_subject_hash: subjectHash })
        .retry(false)
        .abortSignal(AbortSignal.timeout(5000));
      if (error) throw Error("Rate limiter unavailable");
      return parseRateDecision(data);
    },
  };
}
