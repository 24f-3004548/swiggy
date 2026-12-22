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
import { listPools } from "@/lib/pools/repository";
import { canJoin } from "@/lib/pools/rules";
import type { FeeSchedule } from "@/lib/pricing";
import { hubFeeSchedule } from "@/lib/pricing/campus-schedule";
import { composeReply, extractIntent } from "@/lib/sarvam/adapter";
import { getSarvamConfig } from "@/lib/sarvam/client";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { listSlots } from "@/lib/scheduling/repository";
import { CAMPUS_TIME_ZONE, ZERO_WAIT_LIMITS, type Slot } from "@/lib/scheduling/types";
import { guideLiveListings } from "@/lib/swiggy/food-guide";
import {
  campusLabel,
  campusOfHub,
  formatClock,
  hubLabel,
  mergeIntent,
  parseQuery,
  type CatalogVocabulary,
} from "./intent";
import { logProviderFailure, providersForcedToFail } from "./provider";
import { rank, type CandidateItem, type CandidatePool } from "./ranking";
import type { GuideIntent, GuideRequest, GuideResponse, GuideResult, GuideScheduleWindow, LiveListing } from "./types";

export type GuideContext = {
  /** Signed-in account: database catalog, real pools and cart, recorded query. */
  account: { supabase: QuadSupabaseClient; userId: string } | null;
  now?: Date;
  env?: Record<string, string | undefined>;
};

type CatalogData = {
  items: CandidateItem[];
  restaurants: Restaurant[];
  hubs: { id: string; name: string; campusId: string | null }[];
  source: "database" | "demo";
};

const LIVE_FAILURE = "Food Guide couldn't reach live restaurant data. Showing demo results.";
const LANGUAGE_FAILURE = "Food Guide's language service was unavailable, so it used built-in understanding.";

function demoCatalog(): CatalogData {
  return {
    items: DEMO_ITEMS.map((item) => ({ ...item, ...DEMO_ITEM_DETAILS[item.id] })),
    restaurants: DEMO_RESTAURANTS.map((restaurant) => ({ ...restaurant })),
    hubs: DEMO_CAMPUSES.flatMap((campus) => campus.hubs.map((hub) => ({ id: hub.id, name: hub.name, campusId: campus.id }))),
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
    supabase.from("campus_hubs").select("id, name, campus_id").order("sort_order"),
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
    hubs: hubs.data.map((row) => ({ id: row.id, name: row.name, campusId: row.campus_id ?? null })),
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

const MEAL_TIME_LABELS: Record<NonNullable<GuideIntent["mealTime"]>, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  late: "Late night",
};

type PlaceResolution = {
  /** Hub the results are for. Always the request hub unless the student named one hub on the same campus. */
  hubId: string;
  /** Chip for the place the student named, if any. */
  mentionedLabel: string | null;
  campusMismatch: GuideResponse["campusMismatch"];
  hubAmbiguity: GuideResponse["hubAmbiguity"];
  clarification: string | null;
};

/**
 * Applies the campus and hub the student named without ever silently moving
 * them: results change hub only for a single named hub on the request hub's
 * campus. Other campuses and ambiguous names come back as a question.
 * Mutates `intent` to drop unknown hubs and record a resolved hub.
 */
function resolvePlace(intent: GuideIntent, requestHubId: string, knownHubIds: ReadonlySet<string>): PlaceResolution {
  const currentCampusId = campusOfHub(requestHubId);
  intent.mentionedHubIds = intent.mentionedHubIds.filter((id) => knownHubIds.has(id));
  if (intent.hubId && !knownHubIds.has(intent.hubId)) intent.hubId = null;
  if (intent.hubId && !intent.mentionedHubIds.includes(intent.hubId)) intent.mentionedHubIds = [intent.hubId];

  const resolution: PlaceResolution = {
    hubId: requestHubId,
    mentionedLabel: null,
    campusMismatch: null,
    hubAmbiguity: null,
    clarification: null,
  };

  // A name shared by several hubs: the named campus, then the current campus, decide.
  if (!intent.hubId && intent.mentionedHubIds.length > 1) {
    for (const campusId of [intent.campusId, currentCampusId]) {
      const onCampus = intent.mentionedHubIds.filter((id) => campusId && campusOfHub(id) === campusId);
      if (onCampus.length === 1) {
        intent.hubId = onCampus[0];
        intent.mentionedHubIds = onCampus;
        intent.campusId = campusId;
        break;
      }
    }
    if (!intent.hubId) {
      const options = intent.mentionedHubIds.map((id) => ({ hubId: id, campusId: campusOfHub(id) ?? "", label: hubLabel(id) }));
      const names = [...new Set(intent.mentionedHubIds.map((id) => hubLabel(id).split(" · ").pop()!))];
      resolution.hubAmbiguity = { label: names.join(" or "), options };
      resolution.mentionedLabel = names.join(" or ");
      resolution.clarification = `Which one did you mean: ${options.map((option) => option.label).join(" or ")}? Showing meals for ${hubLabel(requestHubId)} until you choose.`;
      return resolution;
    }
  }

  const mentionedCampusId = intent.hubId ? (campusOfHub(intent.hubId) ?? intent.campusId) : intent.campusId;
  if (intent.hubId) resolution.mentionedLabel = hubLabel(intent.hubId);
  else if (intent.campusId) resolution.mentionedLabel = campusLabel(intent.campusId);
  if (!mentionedCampusId) return resolution;

  if (currentCampusId && mentionedCampusId !== currentCampusId) {
    resolution.campusMismatch = { mentionedCampusId, mentionedHubId: intent.hubId, currentCampusId };
    resolution.clarification = `You're ordering for ${hubLabel(requestHubId)}. Switch to ${resolution.mentionedLabel} to see meals there?`;
    return resolution;
  }
  if (intent.hubId && mentionedCampusId === currentCampusId) resolution.hubId = intent.hubId;
  return resolution;
}

function understoodChips(intent: GuideIntent, catalog: CatalogData, hubName: string, mentioned: string | null): string[] {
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
  if (intent.mealTime) chips.push(MEAL_TIME_LABELS[intent.mealTime]);
  if (intent.desiredTime) chips.push(formatClock(intent.desiredTime));
  if (intent.wantsSchedule) chips.push("Schedule ahead");
  if (mentioned && mentioned !== hubName) chips.push(mentioned);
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

/** Target pickup time when the student named a meal but no clock time. Campus-local. */
const MEAL_DEFAULT_TIME: Record<NonNullable<GuideIntent["mealTime"]>, string> = {
  breakfast: "08:30",
  lunch: "13:00",
  dinner: "20:00",
  late: "23:00",
};
const MAX_WINDOW_RESTAURANTS = 3;
const MAX_WINDOWS = 3;
const MINUTE = 60_000;

const campusDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: CAMPUS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Campus-local YYYY-MM-DD for an instant. */
function campusDate(instant: number): string {
  return campusDateFormat.format(new Date(instant));
}

/** Instant for a campus-local date and "HH:mm". Asia/Kolkata has no daylight saving. */
function campusInstant(date: string, clock: string): number {
  return Date.parse(`${date}T${clock}:00+05:30`);
}

/**
 * The pickup time to aim for: the named time, else the meal's usual time,
 * else two hours from now. A time today that is already past (or inside the
 * reservation lead time) moves to tomorrow.
 */
export function scheduleTarget(intent: GuideIntent, now: Date): { date: string; target: number } {
  const clock = intent.desiredTime ?? (intent.mealTime ? MEAL_DEFAULT_TIME[intent.mealTime] : null);
  if (!clock) {
    const target = now.getTime() + 120 * MINUTE;
    return { date: campusDate(target), target };
  }
  const today = campusDate(now.getTime());
  const todayTarget = campusInstant(today, clock);
  if (todayTarget - now.getTime() > ZERO_WAIT_LIMITS.leadMinutes * MINUTE) return { date: today, target: todayTarget };
  const tomorrow = campusDate(campusInstant(today, "12:00") + 24 * 60 * MINUTE);
  return { date: tomorrow, target: campusInstant(tomorrow, clock) };
}

/**
 * Read-only Zero-Wait suggestions for the restaurants already recommended at
 * the results hub, so budget and diet filters carry over. Never reserves.
 * A restaurant whose slots cannot be listed is skipped.
 */
async function zeroWaitWindows(
  supabase: QuadSupabaseClient,
  hub: { id: string; campusId: string },
  intent: GuideIntent,
  results: readonly GuideResult[],
  now: Date,
): Promise<GuideScheduleWindow[]> {
  if (!intent.wantsSchedule && !intent.mealTime && !intent.desiredTime) return [];
  const top = new Map<string, GuideResult>();
  for (const result of results) {
    if (top.size === MAX_WINDOW_RESTAURANTS) break;
    if (!top.has(result.restaurant.id)) top.set(result.restaurant.id, result);
  }
  if (top.size === 0) return [];

  const { date, target } = scheduleTarget(intent, now);
  const distance = (slot: Slot) => Math.abs(Date.parse(slot.startsAt) - target);
  const picks = await Promise.all(
    [...top.values()].map(async (result) => {
      let slots: Slot[];
      try {
        const list = await listSlots(supabase, { hubId: hub.id, restaurantId: result.restaurant.id, date });
        slots = Array.isArray(list?.slots) ? list.slots : [];
      } catch (error) {
        console.warn("[food-guide] zero-wait slots unavailable", error instanceof MarketplaceError ? error.code : "error");
        return null;
      }
      const nearest = slots
        .filter((slot) => (slot.status === "open" || slot.status === "limited") && Number.isFinite(Date.parse(slot.startsAt)))
        .sort((a, b) => distance(a) - distance(b) || Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
      if (!nearest) return null;
      const window: GuideScheduleWindow = {
        id: nearest.id,
        slotId: nearest.id,
        hubId: hub.id,
        campusId: hub.campusId,
        restaurantId: result.restaurant.id,
        restaurantName: result.restaurant.name,
        startsAt: nearest.startsAt,
        endsAt: nearest.endsAt,
        estimatedArrival: { from: nearest.estimatedArrival.from, to: nearest.estimatedArrival.to },
        status: nearest.status as GuideScheduleWindow["status"],
        remaining: typeof nearest.remaining === "number" ? nearest.remaining : null,
        desiredTime: intent.desiredTime,
        estimatedTotalPaise: result.price.soloTotalPaise,
        verified: true,
        simulated: true,
      };
      return { window, slot: nearest };
    }),
  );
  return picks
    .filter((pick): pick is NonNullable<typeof pick> => pick !== null)
    .sort(
      (a, b) =>
        distance(a.slot) - distance(b.slot) ||
        Date.parse(a.slot.startsAt) - Date.parse(b.slot.startsAt) ||
        a.window.restaurantId.localeCompare(b.window.restaurantId),
    )
    .slice(0, MAX_WINDOWS)
    .map((pick) => pick.window);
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
  const providers: GuideResponse["providers"] = {
    sarvam: forced ? "failed" : sarvamConfig ? "skipped" : "unconfigured",
    // Live listings need the signed-in student's own Swiggy connection.
    swiggyMcp: forced ? "failed" : "unconfigured",
  };
  let fallbackReason: string | null = forced ? LIVE_FAILURE : null;

  const parsed = parseQuery(request.query, vocabulary);
  let intentSource: GuideResponse["provenance"]["intent"] = "rules";
  if (sarvamConfig) {
    try {
      const extracted = await extractIntent(sarvamConfig, request.query, vocabulary);
      // Campus, hub and clock time come from the rules only.
      const { campusId: _campus, hubId: _hub, mentionedHubIds: _mentioned, desiredTime: _time, ...model } = extracted;
      void [_campus, _hub, _mentioned, _time];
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
  const place = resolvePlace(intent, request.hubId, new Set(catalog.hubs.map((hub) => hub.id)));
  const hubId = place.hubId;
  const hubName = hubLabel(hubId, catalog.hubs.find((hub) => hub.id === hubId)!.name);

  // 2. Live listings (display-only) from the student's own Swiggy connection.
  let liveListings: LiveListing[] = [];
  if (!forced) {
    const live = await guideLiveListings(context.account, hubId, request.query, env);
    liveListings = live.listings;
    providers.swiggyMcp = live.state;
    if (live.state === "failed") fallbackReason = LIVE_FAILURE;
  }

  // 3. Grounded ranking over real catalog, pools and pricing. Accounts price
  // with the results hub's active campus fee rule; demo uses the default.
  const [pools, schedule] = await Promise.all([
    poolContext(request, hubId, context, now),
    context.account ? hubFeeSchedule(context.account.supabase, hubId) : Promise.resolve<FeeSchedule | undefined>(undefined),
  ]);
  const results = rank({
    intent,
    hubId,
    items: catalog.items,
    restaurants: catalog.restaurants,
    pools: pools.pools,
    cartRestaurantId: pools.cartRestaurantId,
    attributeSource: catalog.source === "database" ? "database" : "simulated-catalog",
    schedule,
  });

  // Zero-Wait suggestions: accounts only, for the results hub only. Demo
  // browsers compute their own windows from the intent.
  const resultsHub = catalog.hubs.find((hub) => hub.id === hubId)!;
  const windows = context.account
    ? await zeroWaitWindows(
        context.account.supabase,
        { id: hubId, campusId: resultsHub.campusId ?? campusOfHub(hubId) ?? "" },
        intent,
        results,
        now,
      )
    : [];

  let message = summary(results.length, intent, hubName);
  if (sarvamConfig && providers.sarvam === "ok" && HINGLISH.test(request.query)) {
    try {
      message = (await composeReply(sarvamConfig, request.query, message)) ?? message;
    } catch (error) {
      logProviderFailure("sarvam", error);
    }
  }

  if (hubId !== request.hubId) message = `Showing meals for ${hubName}. ${message}`;

  const clarification =
    place.clarification ??
    (parsed.empty && !request.previous
      ? "What are you in the mood for? Try a budget like “under ₹150”, a dish like biryani or momos, or a diet such as vegetarian."
      : null);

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
    understood: understoodChips(intent, catalog, hubName, place.mentionedLabel),
    message,
    clarification,
    campusMismatch: place.campusMismatch,
    hubAmbiguity: place.hubAmbiguity,
    results,
    followUps: place.hubAmbiguity
      ? place.hubAmbiguity.options.map((option) => ({ label: option.label, query: option.campusId ? campusLabel(option.campusId) : option.label })).slice(0, 4)
      : followUps(intent, results.length, pools.pools.some((pool) => pool.joinable || pool.joined)),
    liveListings,
    zeroWaitWindows: windows,
    provenance: { intent: intentSource, catalog: catalog.source, pools: pools.source },
    providers,
    source: providers.sarvam === "ok" || providers.swiggyMcp === "ok" ? "live" : "demo",
    fallbackReason,
    generatedAt: now.toISOString(),
  };
}
