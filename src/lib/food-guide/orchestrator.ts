/**
 * Food Guide orchestration. Deterministic rules always run; Sarvam (when
 * configured) can only fill intent fields the rules left unset and rephrase
 * the summary in the student's register; Swiggy MCP (when configured) can only
 * add read-only listings. Catalog, availability, pools and every amount come
 * from application data and the pricing engine.
 */
import { randomUUID } from "node:crypto";
import { DEMO_CAMPUSES, type Restaurant } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { DIETARY_OPTIONS } from "@/lib/demo/preferences";
import { DEMO_ITEM_DETAILS, DEMO_ITEMS, DEMO_RESTAURANTS } from "@/lib/marketplace/demo-catalog";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { fetchCart } from "@/lib/marketplace/repository";
import { connectMcp, getMcpConfig } from "@/lib/mcp/client";
import { searchListings } from "@/lib/mcp/swiggy-adapter";
import { listPools } from "@/lib/pools/repository";
import { canJoin } from "@/lib/pools/rules";
import { composeReply, extractIntent } from "@/lib/sarvam/adapter";
import { getSarvamConfig } from "@/lib/sarvam/client";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { mergeIntent, parseQuery, type CatalogVocabulary } from "./intent";
import { logProviderFailure, providersForcedToFail } from "./provider";
import { rank, type CandidateItem, type CandidatePool } from "./ranking";
import type { GuideIntent, GuideRequest, GuideResponse, LiveListing } from "./types";

export type GuideContext = {
  /** Signed-in account: database catalog, real pools and cart, recorded query. */
  account: { supabase: QuadSupabaseClient; userId: string } | null;
  now?: Date;
  env?: Record<string, string | undefined>;
};

type CatalogData = {
  items: CandidateItem[];
  restaurants: Restaurant[];
  hubs: { id: string; name: string }[];
  source: "database" | "demo";
};

const LIVE_FAILURE = "Food Guide couldn't reach live restaurant data. Showing demo results.";
const LANGUAGE_FAILURE = "Food Guide's language service was unavailable, so it used built-in understanding.";

function demoCatalog(): CatalogData {
  return {
    items: DEMO_ITEMS.map((item) => ({ ...item, ...DEMO_ITEM_DETAILS[item.id] })),
    restaurants: DEMO_RESTAURANTS.map((restaurant) => ({ ...restaurant })),
    hubs: DEMO_CAMPUSES.flatMap((campus) => campus.hubs.map((hub) => ({ id: hub.id, name: hub.name }))),
    source: "demo",
  };
}

async function databaseCatalog(supabase: QuadSupabaseClient): Promise<CatalogData> {
  const [restaurants, items, hubs] = await Promise.all([
    supabase.from("restaurants").select("id, name, cuisines, restaurant_hubs(hub_id)").order("sort_order"),
    supabase
      .from("menu_items")
      .select(
        "id, restaurant_id, name, description, dietary, spicy, price_paise, packaging_paise, tax_paise, available, category, filling, high_protein",
      )
      .order("sort_order"),
    supabase.from("campus_hubs").select("id, name").order("sort_order"),
  ]);
  if (restaurants.error || items.error || hubs.error) {
    throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
  }
  return {
    restaurants: restaurants.data.map((row) => ({
      id: row.id,
      name: row.name,
      cuisines: row.cuisines,
      hubIds: row.restaurant_hubs.map((link) => link.hub_id),
    })),
    items: items.data.map((row) => ({
      id: row.id,
      restaurantId: row.restaurant_id,
      name: row.name,
      description: row.description,
      dietary: row.dietary as CandidateItem["dietary"],
      spicy: row.spicy,
      pricePaise: row.price_paise,
      packagingPaise: row.packaging_paise,
      taxPaise: row.tax_paise,
      available: row.available,
      category: row.category,
      filling: row.filling,
      highProtein: row.high_protein,
    })),
    hubs: hubs.data,
    source: "database",
  };
}

/** Pools and cart for the viewer. Accounts use the database; demo uses browser hints. */
async function poolContext(
  request: GuideRequest,
  hubId: string,
  context: GuideContext,
  now: Date,
): Promise<{ pools: CandidatePool[]; cartRestaurantId: string | null; source: GuideResponse["provenance"]["pools"] }> {
  if (context.account) {
    const [pools, cart] = await Promise.all([
      listPools(context.account.supabase, hubId),
      fetchCart(context.account.supabase, context.account.userId, hubId),
    ]);
    return {
      pools: pools.pools
        .filter((pool) => pool.status === "OPEN")
        .map((pool) => ({
          id: pool.id,
          restaurantId: pool.restaurantId,
          participants: pool.participants,
          capacity: pool.capacity,
          closesAt: pool.closesAt,
          joined: pool.joined,
          // The server already decided whether this viewer can join.
          joinable: pool.projectedFeePaise !== null,
        })),
      cartRestaurantId: cart.restaurantId,
      source: "database",
    };
  }

  const hints = (request.demo?.pools ?? []).filter((pool) => pool.hubId === hubId);
  if (!request.demo) return { pools: [], cartRestaurantId: null, source: "none" };
  const cartRestaurantId = request.demo.cartRestaurantId;
  const active = hints.find((pool) => pool.joined && pool.status === "OPEN" && Date.parse(pool.closesAt) > now.getTime());
  return {
    pools: hints
      .filter((pool) => pool.status === "OPEN" && Date.parse(pool.closesAt) > now.getTime())
      .map((pool) => ({
        id: pool.id,
        restaurantId: pool.restaurantId,
        participants: pool.participants,
        capacity: pool.capacity,
        closesAt: pool.closesAt,
        joined: pool.joined,
        joinable: canJoin(
          { ...pool, version: 1 },
          { otherActivePoolId: active && active.id !== pool.id ? active.id : null, cartRestaurantId },
          now,
        ),
      })),
    cartRestaurantId,
    source: "browser-demo",
  };
}

const DIETARY_LABELS = new Map(DIETARY_OPTIONS.map((option) => [option.id, option.label]));

function understoodChips(intent: GuideIntent, catalog: CatalogData, hubName: string): string[] {
  const chips: string[] = [];
  if (intent.budgetPaise !== null) chips.push(`Under ${formatRupees(intent.budgetPaise)}`);
  if (intent.dietary) chips.push(DIETARY_LABELS.get(intent.dietary) ?? intent.dietary);
  if (intent.spicy === true) chips.push("Spicy");
  if (intent.spicy === false) chips.push("Not spicy");
  if (intent.filling) chips.push("Filling");
  if (intent.highProtein) chips.push("High protein");
  chips.push(...intent.categories);
  for (const id of intent.restaurantIds) {
    const restaurant = catalog.restaurants.find((entry) => entry.id === id);
    if (restaurant) chips.push(restaurant.name);
  }
  chips.push(...intent.terms.map((term) => term[0].toUpperCase() + term.slice(1)));
  if (intent.zeroDelivery) chips.push("₹0 delivery");
  else if (intent.poolOnly) chips.push("Pools only");
  if (intent.groupSize) chips.push(intent.groupSize === 2 ? "With your roommate" : `Group of ${intent.groupSize}`);
  if (intent.sort === "cheapest") chips.push("Cheapest first");
  chips.push(hubName);
  return chips;
}

function summary(count: number, intent: GuideIntent, hubName: string): string {
  const parts: string[] = [];
  if (intent.spicy === true) parts.push("spicy");
  if (intent.spicy === false) parts.push("mild");
  if (intent.dietary) parts.push((DIETARY_LABELS.get(intent.dietary) ?? intent.dietary).toLowerCase());
  if (intent.filling) parts.push("filling");
  if (intent.highProtein) parts.push("high-protein");
  const noun = count === 1 ? "meal" : "meals";
  const budget = intent.budgetPaise !== null ? ` under ${formatRupees(intent.budgetPaise)} all-in` : "";
  const pool = intent.zeroDelivery ? " with a ₹0-delivery pool" : intent.poolOnly ? " with a pool you can join" : "";
  if (count === 0) {
    return `No ${[...parts, "meals"].join(" ")}${budget}${pool} at ${hubName} right now. Try loosening a filter.`;
  }
  const order = intent.sort === "cheapest" ? ", cheapest first" : "";
  return `${count} ${[...parts, noun].join(" ")}${budget}${pool} at ${hubName}${order}. Totals include packaging, tax and delivery.`;
}

function followUps(intent: GuideIntent, resultCount: number, poolsAvailable: boolean): GuideResponse["followUps"] {
  const options: GuideResponse["followUps"] = [];
  if (resultCount === 0) {
    if (intent.budgetPaise !== null) {
      const higher = formatRupees(intent.budgetPaise + 5000);
      options.push({ label: `Raise budget to ${higher}`, query: `Under ${higher}` });
    }
    options.push({ label: "Clear filters", query: "start over" });
    return options.slice(0, 4);
  }
  if (intent.sort !== "cheapest") options.push({ label: "Show cheaper options", query: "Show cheaper options" });
  if (!intent.dietary) options.push({ label: "Make it vegetarian", query: "Make it vegetarian" });
  if (intent.spicy !== true) options.push({ label: "Something spicy", query: "Something spicy" });
  if (!intent.poolOnly && poolsAvailable) options.push({ label: "Only meals with a pool", query: "Only meals with a pool" });
  if (!intent.filling) options.push({ label: "More filling", query: "Something filling" });
  return options.slice(0, 4);
}

const HINGLISH = /[ऀ-ॿ]|\b(bhai|kuch|bata|batao|ke andar|chahiye|khana|sasta|teekha|yaar|dost|aur)\b/i;

export async function runFoodGuide(request: GuideRequest, context: GuideContext): Promise<GuideResponse> {
  const now = context.now ?? new Date();
  const env = context.env ?? process.env;
  const catalog = context.account ? await databaseCatalog(context.account.supabase) : demoCatalog();
  if (!catalog.hubs.some((hub) => hub.id === request.hubId)) {
    throw new MarketplaceError("unknown_hub", "That hub does not exist.");
  }

  const vocabulary: CatalogVocabulary = {
    categories: [...new Set(catalog.items.map((item) => item.category))],
    restaurants: catalog.restaurants.map(({ id, name }) => ({ id, name })),
    hubs: catalog.hubs,
  };

  // 1. Intent: rules always; Sarvam may fill gaps.
  const forced = providersForcedToFail(env);
  const sarvamConfig = forced ? null : getSarvamConfig(env);
  const mcpConfig = forced ? null : getMcpConfig(env);
  const providers: GuideResponse["providers"] = {
    sarvam: forced ? "failed" : sarvamConfig ? "skipped" : "unconfigured",
    swiggyMcp: forced ? "failed" : mcpConfig ? "skipped" : "unconfigured",
  };
  let fallbackReason: string | null = forced ? LIVE_FAILURE : null;

  const parsed = parseQuery(request.query, vocabulary);
  let intentSource: GuideResponse["provenance"]["intent"] = "rules";
  if (sarvamConfig) {
    try {
      const model = await extractIntent(sarvamConfig, request.query, vocabulary);
      // Rules win on conflict; the model only fills fields the rules left unset.
      parsed.set = { ...model, ...parsed.set };
      parsed.empty = parsed.empty && Object.keys(model).length === 0;
      providers.sarvam = "ok";
      intentSource = "sarvam";
    } catch (error) {
      logProviderFailure("sarvam", error);
      providers.sarvam = "failed";
      fallbackReason = LANGUAGE_FAILURE;
    }
  }
  const intent = mergeIntent(request.previous, parsed);
  if (intent.hubId && !catalog.hubs.some((hub) => hub.id === intent.hubId)) intent.hubId = null;
  const hubId = intent.hubId ?? request.hubId;
  const hubName = catalog.hubs.find((hub) => hub.id === hubId)!.name;

  // 2. Live listings (display-only) when a read-only MCP search exists.
  let liveListings: LiveListing[] = [];
  if (mcpConfig) {
    let session: Awaited<ReturnType<typeof connectMcp>> | null = null;
    try {
      session = await connectMcp(mcpConfig);
      liveListings = await searchListings(session, request.query);
      providers.swiggyMcp = "ok";
    } catch (error) {
      logProviderFailure("swiggy-mcp", error);
      providers.swiggyMcp = "failed";
      fallbackReason = LIVE_FAILURE;
    } finally {
      await session?.close();
    }
  }

  // 3. Grounded ranking over real catalog, pools and pricing.
  const pools = await poolContext(request, hubId, context, now);
  const results = rank({
    intent,
    hubId,
    items: catalog.items,
    restaurants: catalog.restaurants,
    pools: pools.pools,
    cartRestaurantId: pools.cartRestaurantId,
    attributeSource: catalog.source === "database" ? "database" : "simulated-catalog",
  });

  let message = summary(results.length, intent, hubName);
  if (sarvamConfig && providers.sarvam === "ok" && HINGLISH.test(request.query)) {
    try {
      message = (await composeReply(sarvamConfig, request.query, message)) ?? message;
    } catch (error) {
      logProviderFailure("sarvam", error);
    }
  }

  const clarification =
    parsed.empty && !request.previous
      ? "What are you in the mood for? Try a budget like “under ₹150”, a dish like biryani or momos, or a diet such as vegetarian."
      : null;

  // 4. Record the search for signed-in students (structured intent only).
  let queryId: string = randomUUID();
  if (context.account) {
    const { data, error } = await context.account.supabase.rpc("record_guide_query", {
      p_request_id: request.requestId,
      p_hub_id: hubId,
      p_intent: intent,
      p_result_count: results.length,
      p_intent_source: intentSource,
      p_fallback: fallbackReason !== null,
    });
    if (error) {
      if (error.code === "QA429") throw new MarketplaceError("rate_limited", "Too many searches. Wait a moment.");
      console.warn("[food-guide] record failed", error.code);
    } else if (typeof data === "string") {
      queryId = data;
    }
  }

  return {
    queryId,
    intent,
    understood: understoodChips(intent, catalog, hubName),
    message,
    clarification,
    results,
    followUps: followUps(intent, results.length, pools.pools.some((pool) => pool.joinable || pool.joined)),
    liveListings,
    provenance: { intent: intentSource, catalog: catalog.source, pools: pools.source },
    providers,
    source: providers.sarvam === "ok" || providers.swiggyMcp === "ok" ? "live" : "demo",
    fallbackReason,
    generatedAt: now.toISOString(),
  };
}
