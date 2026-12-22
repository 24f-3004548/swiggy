import { z } from "zod";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { DEFAULT_FEE_SCHEDULE, type FeeSchedule } from "./delivery-fee";

const scheduleSchema = z.object({
  schedulePaise: z
    .tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int()])
    .refine(([a, b, c, d]) => a >= b && b >= c && c >= d && d >= 0),
});

/**
 * The delivery-fee schedule for new quotes at a hub: the campus's active fee
 * rule, else the illustrative default. Used for cart and pool estimates; the
 * database applies the same schedule when it computes the authoritative
 * checkout quote, and confirmed quotes never change.
 */
export async function hubFeeSchedule(supabase: QuadSupabaseClient, hubId: string): Promise<FeeSchedule> {
  const rpc = supabase.rpc as unknown as (
    name: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code: string } | null }>;
  const { data, error } = await rpc.call(supabase, "fee_schedule", { p_hub_id: hubId });
  const parsed = scheduleSchema.safeParse(data);
  if (error || !parsed.success) {
    // Estimates fall back to the default; checkout still quotes from the database.
    console.warn("[pricing] fee schedule unavailable", error?.code ?? "invalid_response");
    return DEFAULT_FEE_SCHEDULE;
  }
  return parsed.data.schedulePaise as unknown as FeeSchedule;
}
