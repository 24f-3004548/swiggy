import type { PostgrestError } from "@supabase/supabase-js";
import { MarketplaceError } from "@/lib/marketplace/errors";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type {
  Checkout,
  CheckoutResponse,
  Order,
  OrderListResponse,
  OrderResponse,
  PickupCollect,
  PickupUpdate,
  QuoteAction,
  SharedClaim,
  SplitVote,
  VersionAction,
} from "./types";

/**
 * Account-mode checkout and order access. Every amount comes from the
 * database, which computes quotes from trusted snapshot prices; requests only
 * carry versions, portions and choices. Identity comes from auth.uid().
 */

const ERRORS: Record<string, [MarketplaceError["code"], string]> = {
  QA400: ["invalid_request", "That request is not valid."],
  QA401: ["unauthenticated", "Sign in to continue."],
  QA403: ["forbidden", "That action is not allowed."],
  QA404: ["unknown_hub", "Choose another hub on this campus."],
  QA407: ["unknown_checkout", "That checkout does not exist."],
  QA408: ["unknown_order", "That order does not exist."],
  QA409: ["stale_version", "This checkout just changed. Refresh to review the latest quote."],
  QA433: ["request_conflict", "That request was already used for a different action."],
  QA435: ["checkout_closed", "This checkout can no longer change."],
  QA436: ["not_confirmed", "Everyone must confirm this quote before paying."],
  QA438: ["pickup_locked", "Too many wrong codes. Ask hub staff for help."],
  QA439: ["pickup_not_ready", "Your bag has not reached the hub yet."],
  QA440: ["invalid_split", "That dish cannot be shared this way."],
};

function fail(error: PostgrestError, context: string): never {
  const known = ERRORS[error.code];
  // Use the database's own safe copy where it is more specific.
  if (known) throw new MarketplaceError(known[0], error.code === "QA403" || error.code === "QA404" || error.code === "QA440" ? error.message : known[1]);
  console.error(`[checkout] ${context}`, error.code);
  throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
}

type Envelope<K extends string, T> = { [key in K]: T } & { serverTime: string; outcome?: string };

function checkoutResult(data: unknown): CheckoutResponse {
  const { checkout, serverTime, outcome } = data as Envelope<"checkout", Checkout>;
  if (outcome === "requoted") {
    throw new MarketplaceError(
      "quote_changed",
      "An item became unavailable, so the quote changed. Review the new amount and confirm again.",
    );
  }
  return { checkout, serverTime };
}

function orderResult(data: unknown): OrderResponse {
  const { order, serverTime, outcome } = data as Envelope<"order", Order>;
  if (outcome === "invalid_code") {
    const left = order.pickupAttemptsRemaining;
    throw new MarketplaceError(
      left > 0 ? "invalid_pickup_code" : "pickup_locked",
      left > 0
        ? `That code does not match. ${left} attempt${left === 1 ? "" : "s"} left.`
        : "Too many wrong codes. Ask hub staff for help.",
    );
  }
  return { order, serverTime };
}

export async function getCheckout(supabase: QuadSupabaseClient, poolId: string) {
  const { data, error } = await supabase.rpc("get_checkout", { p_pool_id: poolId });
  if (error) fail(error, "get");
  return checkoutResult(data);
}

export async function voteSplit(supabase: QuadSupabaseClient, poolId: string, vote: SplitVote) {
  const { data, error } = await supabase.rpc("checkout_vote", {
    p_pool_id: poolId,
    p_equal: vote.equal,
    p_version: vote.version,
    p_request_id: vote.requestId,
  });
  if (error) fail(error, "vote");
  return checkoutResult(data);
}

export async function claimShared(supabase: QuadSupabaseClient, poolId: string, claim: SharedClaim) {
  const { data, error } = await supabase.rpc("checkout_share", {
    p_pool_id: poolId,
    p_item_id: claim.itemId,
    p_portions: claim.portions,
    p_version: claim.version,
    p_request_id: claim.requestId,
  });
  if (error) fail(error, "share");
  return checkoutResult(data);
}

export async function quoteAction(
  supabase: QuadSupabaseClient,
  action: "confirm" | "pay",
  poolId: string,
  body: QuoteAction,
) {
  const { data, error } = await supabase.rpc(action === "confirm" ? "checkout_confirm" : "checkout_pay", {
    p_pool_id: poolId,
    p_quote_version: body.quoteVersion,
    p_request_id: body.requestId,
  });
  if (error) fail(error, action);
  return checkoutResult(data);
}

export async function withdraw(supabase: QuadSupabaseClient, poolId: string, body: VersionAction) {
  const { data, error } = await supabase.rpc("checkout_withdraw", {
    p_pool_id: poolId,
    p_version: body.version,
    p_request_id: body.requestId,
  });
  if (error) fail(error, "withdraw");
  return checkoutResult(data);
}

export async function listOrders(supabase: QuadSupabaseClient): Promise<OrderListResponse> {
  const { data, error } = await supabase.rpc("list_orders");
  if (error) fail(error, "list orders");
  return data as unknown as OrderListResponse;
}

export async function getOrder(supabase: QuadSupabaseClient, orderId: string) {
  const { data, error } = await supabase.rpc("get_order", { p_order_id: orderId });
  if (error) fail(error, "get order");
  return orderResult(data);
}

export async function updatePickup(supabase: QuadSupabaseClient, orderId: string, body: PickupUpdate) {
  const { data, error } = await supabase.rpc("order_pickup", {
    p_order_id: orderId,
    p_assistance: body.assistance,
    // Generated types mark nullable function arguments as non-null.
    p_alternate_hub_id: body.alternateHubId as string,
    p_request_id: body.requestId,
  });
  if (error) fail(error, "pickup");
  return orderResult(data);
}

export async function collectBag(supabase: QuadSupabaseClient, orderId: string, body: PickupCollect) {
  const { data, error } = await supabase.rpc("order_collect", {
    p_order_id: orderId,
    p_code: body.code,
    p_request_id: body.requestId,
  });
  if (error) fail(error, "collect");
  return orderResult(data);
}

/** Records that the viewer has seen items removed from their order. Idempotent. */
export async function acknowledgeAdjustments(supabase: QuadSupabaseClient, orderId: string) {
  // Not yet in the generated database types.
  const rpc = supabase.rpc as unknown as (
    name: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: PostgrestError | null }>;
  const { data, error } = await rpc.call(supabase, "acknowledge_order_adjustments", { p_order_id: orderId });
  if (error) fail(error, "acknowledge adjustments");
  return orderResult(data);
}
