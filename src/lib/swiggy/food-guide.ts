/**
 * Display-only live listings for Food Guide, using the requesting student's
 * own Swiggy connection. Signed out, not connected or expired means
 * "unconfigured"; there is no shared token fallback.
 */
import type { LiveListing, ProviderState } from "@/lib/food-guide/types";
import { MarketplaceError } from "@/lib/marketplace/errors";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { activeConnection, configProblem } from "./connection";
import { searchDishes, type DiscoveryDeps } from "./discovery";
import { discoveryLocationForHub } from "./location";

const MAX_GUIDE_LISTINGS = 5;

export type GuideLiveListings = { state: ProviderState; listings: LiveListing[] };

export async function guideLiveListings(
  account: { supabase: QuadSupabaseClient; userId: string } | null,
  hubId: string,
  query: string,
  env: Record<string, string | undefined> = process.env,
  deps: DiscoveryDeps = {},
): Promise<GuideLiveListings> {
  if (!account || configProblem(env)) return { state: "unconfigured", listings: [] };
  const location = discoveryLocationForHub(hubId);
  if (!location) return { state: "skipped", listings: [] };
  const trimmed = query.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!trimmed) return { state: "skipped", listings: [] };
  try {
    const auth = await activeConnection(account.supabase, env);
    const result = await searchDishes({ userId: account.userId, auth, location, query: trimmed, env, deps });
    return {
      state: "ok",
      listings: result.dishes.slice(0, MAX_GUIDE_LISTINGS).map((dish) => ({
        name: dish.name,
        restaurantName: dish.restaurant.name ?? "",
        // Swiggy does not document the price unit, so it is never converted to paise.
        pricePaise: null,
        providerPrice: dish.price,
        url: null,
      })),
    };
  } catch (error) {
    if (error instanceof MarketplaceError && (error.code === "swiggy_not_connected" || error.code === "swiggy_expired")) {
      return { state: "unconfigured", listings: [] };
    }
    if (!(error instanceof MarketplaceError)) console.warn("[swiggy-mcp] food guide unexpected", error instanceof Error ? error.name : "error");
    return { state: "failed", listings: [] };
  }
}
