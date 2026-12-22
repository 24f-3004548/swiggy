import type { PostgrestError } from "@supabase/supabase-js";
import { MarketplaceError } from "@/lib/marketplace/errors";
import type { ApiErrorCode } from "@/lib/marketplace/types";
import type { QuadSupabaseClient } from "@/lib/supabase/server";

/**
 * Shared RPC access for the scheduling, social, operations, pickup and vendor
 * modules. Database functions raise custom SQLSTATE codes with safe,
 * user-facing messages; this maps them to API error codes. Unknown errors
 * are logged by code only and become a generic 500.
 */

const CODES: Record<string, ApiErrorCode> = {
  QA400: "invalid_request",
  QA401: "unauthenticated",
  QA403: "forbidden",
  QA404: "unknown_hub",
  QA408: "unknown_order",
  QA409: "stale_version",
  QA421: "unknown_item",
  QA422: "item_unavailable",
  QA423: "hub_not_served",
  QA429: "rate_limited",
  QA433: "request_conflict",
  QA438: "pickup_locked",
  QA439: "pickup_not_ready",
  QA450: "unknown_entity",
  QA451: "slot_full",
  QA452: "slot_expired",
  QA453: "already_reserved",
  QA454: "restaurant_unavailable",
  QA455: "unknown_reservation",
  QA456: "not_cancellable",
  QA457: "no_proposed_change",
  QA460: "unknown_routine",
  QA461: "routine_limit",
  QA462: "invalid_schedule",
  QA470: "social_disabled",
  QA471: "unknown_event",
  QA472: "event_full",
  QA473: "event_closed",
  QA474: "unknown_person",
  QA475: "cannot_block_self",
  QA476: "unknown_report_target",
  QA477: "unknown_report",
  QA478: "unknown_circle",
  QA480: "unknown_bag",
  QA481: "not_verified",
  QA482: "already_collected",
  QA485: "unknown_batch",
  QA486: "invalid_transition",
  QA490: "unknown_notification",
};

/** Throws the API error for a database error. */
export function failRpc(error: Pick<PostgrestError, "code" | "message">, context: string): never {
  const code = CODES[error.code];
  // Messages raised with these codes are written as safe user-facing copy.
  if (code) throw new MarketplaceError(code, error.message || "That request could not be completed.");
  console.error(`[rpc] ${context}`, error.code);
  throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
}

/**
 * Calls a security-definer database function and returns its JSON result.
 * Identity always comes from the session cookie, never from arguments.
 */
export async function callRpc<T>(
  supabase: QuadSupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  // The generated client types are narrower than this generic helper.
  const rpc = supabase.rpc as unknown as (
    name: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: PostgrestError | null }>;
  const { data, error } = await rpc.call(supabase, fn, args);
  if (error) failRpc(error, fn);
  return data as T;
}
