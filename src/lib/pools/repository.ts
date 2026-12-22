import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import { MarketplaceError } from "@/lib/marketplace/errors";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type { FeeSchedule } from "@/lib/pricing";
import { hubFeeSchedule } from "@/lib/pricing/campus-schedule";
import { withFees } from "./rules";
import type {
  PoolChange,
  PoolCreate,
  PoolListResponse,
  PoolResponse,
  PulseResponse,
} from "./types";
import { PULSE_MIN_PARTICIPANTS } from "./types";

/**
 * Account-mode pool access. Every call runs with the signed-in student's
 * session; the database functions derive identity from auth.uid().
 */

const POOL_ERRORS: Record<string, [MarketplaceError["code"], string]> = {
  QA400: ["invalid_request", "That pool request is not valid."],
  QA401: ["unauthenticated", "Sign in to use pools."],
  QA404: ["unknown_hub", "That hub does not exist."],
  QA405: ["unknown_pool", "That pool does not exist."],
  QA406: ["unknown_restaurant", "That restaurant does not exist."],
  QA409: ["stale_version", "This pool just changed. Refresh to see the latest."],
  QA423: ["hub_not_served", "That restaurant does not deliver to this hub."],
  QA425: [
    "cart_conflict",
    "Your cart is from another restaurant. Change your cart or pick a matching pool.",
  ],
  QA430: ["pool_full", "This pool is full."],
  QA431: ["pool_closed", "This pool is no longer open for changes."],
  QA432: ["membership_conflict", "You are already in an open pool at this hub."],
  QA433: ["request_conflict", "That request was already used for a different action."],
};

function fail(error: PostgrestError, context: string): never {
  const known = POOL_ERRORS[error.code];
  if (known) throw new MarketplaceError(known[0], known[1]);
  console.error(`[pools] ${context}`, error.code);
  throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
}

const rowSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  hubId: z.string(),
  status: z.enum(["OPEN", "LOCKED", "EXPIRED", "CANCELLED"]),
  closesAt: z.string(),
  capacity: z.number().int(),
  participants: z.number().int(),
  joined: z.boolean(),
  version: z.number().int(),
  canJoin: z.boolean(),
  simulated: z.boolean().optional(),
  checkoutStatus: z
    .enum(["AWAITING_CONFIRMATION", "AWAITING_PAYMENT", "CONFIRMED", "CANCELLED"])
    .nullable()
    .optional(),
});

function toPool(raw: unknown, schedule?: FeeSchedule) {
  const { canJoin, simulated, ...state } = rowSchema.parse(raw);
  return { ...withFees(state, canJoin, schedule), simulated: simulated ?? false };
}

const responseSchema = z.object({ pool: z.unknown(), serverTime: z.string() });
const listSchema = z.object({ pools: z.array(z.unknown()), serverTime: z.string() });

async function toResponse(supabase: QuadSupabaseClient, data: unknown): Promise<PoolResponse> {
  const parsed = responseSchema.parse(data);
  const hubId = rowSchema.parse(parsed.pool).hubId;
  return { pool: toPool(parsed.pool, await hubFeeSchedule(supabase, hubId)), serverTime: parsed.serverTime };
}

export async function listPools(
  supabase: QuadSupabaseClient,
  hubId: string,
): Promise<PoolListResponse> {
  const { data, error } = await supabase.rpc("list_pools", { p_hub_id: hubId });
  if (error) fail(error, "list");
  const parsed = listSchema.parse(data);
  const schedule = await hubFeeSchedule(supabase, hubId);
  return { pools: parsed.pools.map((pool) => toPool(pool, schedule)), serverTime: parsed.serverTime };
}

export async function getPool(supabase: QuadSupabaseClient, poolId: string): Promise<PoolResponse> {
  const { data, error } = await supabase.rpc("get_pool", { p_pool_id: poolId });
  if (error) fail(error, "get");
  return toResponse(supabase, data);
}

export async function createPool(
  supabase: QuadSupabaseClient,
  create: PoolCreate,
): Promise<PoolResponse> {
  const { data, error } = await supabase.rpc("create_pool", {
    p_restaurant_id: create.restaurantId,
    p_hub_id: create.hubId,
    p_capacity: create.capacity,
    p_duration_minutes: create.durationMinutes,
    p_request_id: create.requestId,
  });
  if (error) fail(error, "create");
  return toResponse(supabase, data);
}

export async function changeMembership(
  supabase: QuadSupabaseClient,
  action: "join" | "leave",
  poolId: string,
  change: PoolChange,
): Promise<PoolResponse> {
  const { data, error } = await supabase.rpc(action === "join" ? "join_pool" : "leave_pool", {
    p_pool_id: poolId,
    p_version: change.version,
    p_request_id: change.requestId,
  });
  if (error) fail(error, action);
  return toResponse(supabase, data);
}

const PULSE_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Recent aggregate activity at one hub. Rows below the privacy threshold never exist. */
export async function listPulse(
  supabase: QuadSupabaseClient,
  hubId: string,
  now: Date = new Date(),
): Promise<PulseResponse> {
  const hub = await supabase.from("campus_hubs").select("id").eq("id", hubId).maybeSingle();
  if (hub.error) fail(hub.error, "pulse hub");
  if (!hub.data) throw new MarketplaceError("unknown_hub", "That hub does not exist.");

  const { data, error } = await supabase
    .from("pulse_events")
    .select("id, restaurant_id, hub_id, participants, occurred_at")
    .eq("hub_id", hubId)
    .gte("participants", PULSE_MIN_PARTICIPANTS)
    .gte("occurred_at", new Date(now.getTime() - PULSE_WINDOW_MS).toISOString())
    .order("occurred_at", { ascending: false })
    .limit(20);
  if (error) fail(error, "pulse");
  return {
    events: data.map((row) => ({
      id: row.id,
      restaurantId: row.restaurant_id,
      hubId: row.hub_id,
      participants: row.participants,
      occurredAt: new Date(row.occurred_at).toISOString(),
    })),
  };
}
