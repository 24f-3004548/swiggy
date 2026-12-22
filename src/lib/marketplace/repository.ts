import type { PostgrestError } from "@supabase/supabase-js";
import type { DietaryTag } from "@/lib/demo/fixture";
import type { DietaryPreference } from "@/lib/demo/preferences";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { hubFeeSchedule } from "@/lib/pricing/campus-schedule";
import { fetchProfileSummary, setAppearance } from "@/lib/profile/repository";
import { quoteCart } from "./cart";
import { MarketplaceError } from "./errors";
import type { Cart, CartLine, CartUpdate, Catalog, Preferences } from "./types";

/**
 * Account-mode data access. Every call runs with the signed-in student's
 * session, so Row Level Security scopes each read and write to that account.
 */

function fail(error: PostgrestError, context: string): never {
  console.error(`[marketplace] ${context}`, error.code, error.message);
  throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
}

async function hubExists(supabase: QuadSupabaseClient, hubId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("campus_hubs")
    .select("id")
    .eq("id", hubId)
    .maybeSingle();
  if (error) fail(error, "hub lookup");
  return data !== null;
}

export async function fetchCatalog(
  supabase: QuadSupabaseClient,
  hubId: string,
): Promise<Catalog | undefined> {
  if (!(await hubExists(supabase, hubId))) return undefined;

  const served = await supabase.from("restaurant_hubs").select("restaurant_id, campus_id").eq("hub_id", hubId);
  if (served.error) fail(served.error, "served restaurants");
  // Hide restaurants an admin paused on this hub's campus (service area status).
  const campusId = served.data[0]?.campus_id;
  const paused = new Set<string>();
  if (campusId) {
    const areas = await supabase
      .from("restaurant_campuses" as never)
      .select("restaurant_id, status")
      .eq("campus_id", campusId);
    if (!areas.error && areas.data) {
      for (const area of areas.data as { restaurant_id: string; status: string }[]) {
        if (area.status !== "live") paused.add(area.restaurant_id);
      }
    }
  }
  const restaurantIds = served.data.map((row) => row.restaurant_id).filter((id) => !paused.has(id));
  if (restaurantIds.length === 0) return { restaurants: [], items: [] };

  const [restaurants, items] = await Promise.all([
    supabase
      .from("restaurants")
      .select("id, name, cuisines, restaurant_hubs(hub_id)")
      .in("id", restaurantIds)
      .order("sort_order")
      .order("id"),
    supabase
      .from("menu_items")
      .select(
        "id, restaurant_id, name, description, dietary, spicy, price_paise, packaging_paise, tax_paise, available",
      )
      .in("restaurant_id", restaurantIds)
      .order("sort_order")
      .order("id"),
  ]);
  if (restaurants.error) fail(restaurants.error, "restaurants");
  if (items.error) fail(items.error, "menu items");

  return {
    restaurants: restaurants.data.map((row) => ({
      id: row.id,
      name: row.name,
      cuisines: row.cuisines,
      hubIds: row.restaurant_hubs.map((link) => link.hub_id).sort(),
    })),
    items: items.data.map((row) => ({
      id: row.id,
      restaurantId: row.restaurant_id,
      name: row.name,
      description: row.description,
      dietary: row.dietary as DietaryTag,
      spicy: row.spicy,
      pricePaise: row.price_paise,
      packagingPaise: row.packaging_paise,
      taxPaise: row.tax_paise,
      available: row.available,
    })),
  };
}

export async function fetchPreferences(
  supabase: QuadSupabaseClient,
  userId: string,
): Promise<Preferences | null> {
  const { data, error } = await supabase
    .from("user_preferences")
    .select("campus_id, hub_id, dietary, budget_paise")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) fail(error, "preferences read");
  if (!data) return null;
  const appearance = await fetchProfileSummary(supabase, userId);
  return {
    campusId: data.campus_id,
    hubId: data.hub_id,
    dietary: data.dietary as DietaryPreference | null,
    budgetPaise: data.budget_paise,
    language: appearance.language,
    theme: appearance.theme,
  };
}

export async function savePreferences(
  supabase: QuadSupabaseClient,
  userId: string,
  preferences: Preferences,
): Promise<Preferences> {
  const { data, error } = await supabase
    .from("user_preferences")
    .upsert({
      user_id: userId,
      campus_id: preferences.campusId,
      hub_id: preferences.hubId,
      dietary: preferences.dietary,
      budget_paise: preferences.budgetPaise,
      updated_at: new Date().toISOString(),
    })
    .select("campus_id, hub_id, dietary, budget_paise")
    .single();
  if (error) {
    // Foreign key violation: the campus and hub pair does not exist.
    if (error.code === "23503") {
      throw new MarketplaceError("unknown_hub", "That hub is not on the selected campus.");
    }
    fail(error, "preferences write");
  }
  // Language and theme live with the profile; absent values stay unchanged.
  await setAppearance(supabase, preferences.language, preferences.theme);
  const appearance = await fetchProfileSummary(supabase, userId);
  return {
    campusId: data.campus_id,
    hubId: data.hub_id,
    dietary: data.dietary as DietaryPreference | null,
    budgetPaise: data.budget_paise,
    language: appearance.language,
    theme: appearance.theme,
  };
}

async function quoteLines(supabase: QuadSupabaseClient, lines: CartLine[], hubId: string) {
  if (lines.length === 0) return null;
  const { data, error } = await supabase
    .from("menu_items")
    .select("id, price_paise, packaging_paise, tax_paise")
    .in(
      "id",
      lines.map((line) => line.itemId),
    );
  if (error) fail(error, "cart prices");
  return quoteCart(
    lines,
    data.map((row) => ({
      id: row.id,
      pricePaise: row.price_paise,
      packagingPaise: row.packaging_paise,
      taxPaise: row.tax_paise,
    })),
    await hubFeeSchedule(supabase, hubId),
  );
}

export async function fetchCart(
  supabase: QuadSupabaseClient,
  userId: string,
  hubId: string,
): Promise<Cart> {
  if (!(await hubExists(supabase, hubId))) {
    throw new MarketplaceError("unknown_hub", "That hub does not exist.");
  }
  const { data, error } = await supabase
    .from("carts")
    .select("restaurant_id, version, cart_items(item_id, quantity)")
    .eq("user_id", userId)
    .eq("hub_id", hubId)
    .maybeSingle();
  if (error) fail(error, "cart read");
  if (!data) return { hubId, restaurantId: null, lines: [], version: 0, quote: null };

  const lines = data.cart_items
    .map((row) => ({ itemId: row.item_id, quantity: row.quantity }))
    .sort((a, b) => a.itemId.localeCompare(b.itemId));
  return {
    hubId,
    restaurantId: data.restaurant_id,
    lines,
    version: data.version,
    quote: await quoteLines(supabase, lines, hubId),
  };
}

const RPC_ERRORS: Record<string, MarketplaceError> = {
  QA400: new MarketplaceError("invalid_request", "That cart update is not valid."),
  QA401: new MarketplaceError("unauthenticated", "Sign in to save your cart."),
  QA404: new MarketplaceError("unknown_hub", "That hub does not exist."),
  QA409: new MarketplaceError(
    "stale_version",
    "Your cart changed in another tab or device. Refresh to see the latest cart.",
  ),
  QA421: new MarketplaceError("unknown_item", "One of these items is no longer on the menu."),
  QA422: new MarketplaceError("item_unavailable", "One of these items is unavailable right now."),
  QA423: new MarketplaceError("hub_not_served", "That restaurant does not deliver to this hub."),
  QA424: new MarketplaceError("mixed_restaurants", "A cart can hold items from one restaurant."),
  QA425: new MarketplaceError(
    "cart_conflict",
    "You are in a pool with another restaurant. Leave the pool to change restaurants.",
  ),
};

/**
 * Replaces the signed-in student's cart for one hub in a single database
 * transaction. The database validates items and the expected version.
 */
export async function replaceCart(
  supabase: QuadSupabaseClient,
  userId: string,
  update: CartUpdate,
): Promise<Cart> {
  const { error } = await supabase.rpc("replace_cart", {
    p_hub_id: update.hubId,
    p_expected_version: update.version,
    p_lines: update.lines,
  });
  if (error) {
    const known = RPC_ERRORS[error.code];
    if (known) throw new MarketplaceError(known.code, known.message);
    fail(error, "cart replace");
  }
  return fetchCart(supabase, userId, update.hubId);
}
