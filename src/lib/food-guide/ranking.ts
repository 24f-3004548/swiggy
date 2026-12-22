/**
 * Grounded, explainable ranking. Every candidate is a real, available catalog
 * item at the hub. Prices come from the pricing engine; pool estimates come
 * from real (or, in demo mode, browser-simulated) pools. Nothing here is
 * model output.
 */
import type { DietaryTag, Restaurant } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { satisfiesDietary } from "@/lib/demo/preferences";
import { getDeliveryFeePerStudent, quoteStudent, type FeeSchedule } from "@/lib/pricing";
import { GUIDE_MAX_RESULTS, type GuideIntent, type GuideResult, type PoolOption } from "./types";

export type CandidateItem = {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  dietary: DietaryTag;
  spicy: boolean;
  pricePaise: number;
  packagingPaise: number;
  taxPaise: number;
  available: boolean;
  category: string;
  filling: boolean;
  highProtein: boolean;
};

export type CandidatePool = {
  id: string;
  restaurantId: string;
  participants: number;
  capacity: number;
  closesAt: string;
  joined: boolean;
  /** The viewer could join now (open, not full, eligible, cart compatible). */
  joinable: boolean;
};

export type RankingInput = {
  intent: GuideIntent;
  hubId: string;
  items: readonly CandidateItem[];
  restaurants: readonly Restaurant[];
  pools: readonly CandidatePool[];
  cartRestaurantId: string | null;
  attributeSource: GuideResult["attributes"]["source"];
  /** The hub's active campus fee rule. Omitted in demo mode, which uses the default schedule. */
  schedule?: FeeSchedule;
};

const PER_RESTAURANT = 2;
/** Drinks and desserts are suggested only when asked for; Food Guide recommends meals. */
const ON_REQUEST = new Set(["Beverages", "Desserts"]);

function quoteFor(item: CandidateItem, participants: number, schedule: FeeSchedule | undefined) {
  return quoteStudent(
    {
      participants,
      subtotalPaise: item.pricePaise,
      packagingPaise: item.packagingPaise,
      taxPaise: item.taxPaise,
      discountPaise: 0,
    },
    schedule,
  );
}

function totalFor(item: CandidateItem, participants: number, schedule: FeeSchedule | undefined): number {
  return quoteFor(item, participants, schedule).totalPaise;
}

/** The pool that gives this meal the lowest per-student delivery. Joined pools win. */
function bestPool(
  item: CandidateItem,
  pools: readonly CandidatePool[],
  soloTotal: number,
  schedule: FeeSchedule | undefined,
): PoolOption | null {
  const options = pools
    .filter((pool) => pool.restaurantId === item.restaurantId && (pool.joined || pool.joinable))
    .map((pool): PoolOption => {
      const participants = pool.joined ? pool.participants : pool.participants + 1;
      const pooledTotalPaise = totalFor(item, participants, schedule);
      return {
        poolId: pool.id,
        participants: pool.participants,
        capacity: pool.capacity,
        closesAt: pool.closesAt,
        joined: pool.joined,
        pooledDeliveryPaise: getDeliveryFeePerStudent(participants, schedule),
        pooledTotalPaise,
        estimatedSavingsPaise: soloTotal - pooledTotalPaise,
      };
    })
    .sort(
      (a, b) =>
        Number(b.joined) - Number(a.joined) ||
        a.pooledTotalPaise - b.pooledTotalPaise ||
        Date.parse(a.closesAt) - Date.parse(b.closesAt) ||
        a.poolId.localeCompare(b.poolId),
    );
  return options[0] ?? null;
}

const DIETARY_LABEL: Record<DietaryTag, string> = {
  vegetarian: "Vegetarian",
  eggetarian: "Contains egg",
  vegan: "Vegan",
  jain: "Jain",
  "non-vegetarian": "Non-vegetarian",
};

type Scored = GuideResult & { score: number; effectiveTotal: number };

export function rank(input: RankingInput): GuideResult[] {
  const { intent, schedule } = input;
  const restaurants = new Map(input.restaurants.map((restaurant) => [restaurant.id, restaurant]));
  const terms = intent.terms.map((term) => term.toLowerCase());
  const scored: Scored[] = [];

  for (const item of input.items) {
    const restaurant = restaurants.get(item.restaurantId);
    // Hard constraints: real, available, served at this hub.
    if (!item.available || !restaurant || !restaurant.hubIds.includes(input.hubId)) continue;
    if (intent.dietary && !satisfiesDietary(item.dietary, intent.dietary)) continue;
    if (intent.spicy !== null && item.spicy !== intent.spicy) continue;
    if (intent.filling && !item.filling) continue;
    if (intent.highProtein && !item.highProtein) continue;
    if (intent.restaurantIds.length > 0 && !intent.restaurantIds.includes(item.restaurantId)) continue;
    if (intent.categories.length === 0 && intent.terms.length === 0 && ON_REQUEST.has(item.category)) continue;
    if (intent.categories.length > 0 && !intent.categories.includes(item.category)) continue;
    const haystack = `${item.name} ${item.description}`.toLowerCase();
    if (terms.length > 0 && !terms.some((term) => haystack.includes(term))) continue;

    const soloQuote = quoteFor(item, 1, schedule);
    const pool = bestPool(item, input.pools, soloQuote.totalPaise, schedule);
    if (intent.poolOnly && !pool) continue;
    if (intent.zeroDelivery && (!pool || pool.pooledDeliveryPaise !== 0)) continue;

    const groupSize = intent.groupSize !== null && intent.groupSize >= 2 ? intent.groupSize : null;
    const groupTotal = groupSize ? totalFor(item, groupSize, schedule) : null;
    const group =
      groupSize && groupTotal !== null
        ? {
            size: groupSize,
            deliveryPaise: getDeliveryFeePerStudent(groupSize, schedule),
            totalPaise: groupTotal,
            estimatedSavingsPaise: soloQuote.totalPaise - groupTotal,
          }
        : null;

    // Budget uses the complete estimate. A real pool or the named group may bring it in.
    const effectiveTotal = Math.min(
      soloQuote.totalPaise,
      pool?.pooledTotalPaise ?? Infinity,
      group?.totalPaise ?? Infinity,
    );
    const budget = intent.budgetPaise;
    if (budget !== null && effectiveTotal > budget) continue;
    const fitsSolo = budget === null || soloQuote.totalPaise <= budget;
    const fitsBudgetOnlyWithPool = !fitsSolo && pool !== null && pool.pooledTotalPaise <= budget!;
    const matchesCart = input.cartRestaurantId === item.restaurantId;

    const reasons: string[] = [];
    if (budget !== null) {
      reasons.push(
        fitsSolo
          ? `${formatRupees(soloQuote.totalPaise)} all-in, within your ${formatRupees(budget)} budget`
          : fitsBudgetOnlyWithPool
            ? `Fits your ${formatRupees(budget)} budget if you join the pool (${formatRupees(pool!.pooledTotalPaise)})`
            : `Fits your ${formatRupees(budget)} budget when ${groupSize} of you share delivery (${formatRupees(groupTotal!)})`,
      );
    }
    if (intent.dietary) reasons.push(DIETARY_LABEL[item.dietary]);
    if (intent.spicy === true) reasons.push("Spicy");
    if (intent.spicy === false) reasons.push("Not spicy");
    if (intent.filling) reasons.push("Filling meal (catalog tag)");
    if (intent.highProtein) reasons.push("High protein (simulated catalog tag)");
    if (pool) {
      reasons.push(
        pool.joined
          ? `You're in this pool: ${formatRupees(pool.pooledDeliveryPaise)} delivery each`
          : `Join ${pool.participants} other${pool.participants === 1 ? "" : "s"} in a pool: ${formatRupees(pool.pooledDeliveryPaise)} delivery instead of ${formatRupees(soloQuote.deliveryFeePaise)}`,
      );
    } else if (group) {
      reasons.push(`Start a pool with ${group.size - 1 === 1 ? "your roommate" : `${group.size - 1} others`}: ${formatRupees(group.deliveryPaise)} delivery each`);
    }
    if (matchesCart) reasons.push("Same restaurant as your cart");
    reasons.push(`${item.category} from ${restaurant.name}`);

    // Explainable score for "best": preferences, cart, pool savings, headroom.
    let score = 0;
    if (matchesCart) score += 30;
    if (pool) score += 20 + pool.estimatedSavingsPaise / 100;
    if (group) score += group.estimatedSavingsPaise / 200;
    if (intent.categories.includes(item.category)) score += 10;
    if (terms.length > 0) score += 10;
    if (budget !== null) score += (10 * (budget - effectiveTotal)) / budget;
    if (item.filling) score += 2;

    scored.push({
      itemId: item.id,
      name: item.name,
      description: item.description,
      restaurant: { id: restaurant.id, name: restaurant.name, cuisines: [...restaurant.cuisines] },
      category: item.category,
      dietary: item.dietary,
      spicy: item.spicy,
      attributes: { filling: item.filling, highProtein: item.highProtein, source: input.attributeSource },
      price: {
        subtotalPaise: soloQuote.subtotalPaise,
        packagingPaise: soloQuote.packagingPaise,
        taxPaise: soloQuote.taxPaise,
        soloDeliveryPaise: soloQuote.deliveryFeePaise,
        soloTotalPaise: soloQuote.totalPaise,
      },
      pool,
      group,
      fitsBudgetOnlyWithPool,
      matchesCart,
      reasons,
      score,
      effectiveTotal,
    });
  }

  scored.sort((a, b) =>
    intent.sort === "cheapest"
      ? a.effectiveTotal - b.effectiveTotal || b.score - a.score || a.itemId.localeCompare(b.itemId)
      : b.score - a.score || a.effectiveTotal - b.effectiveTotal || a.itemId.localeCompare(b.itemId),
  );

  // Variety: at most two dishes per restaurant.
  const perRestaurant = new Map<string, number>();
  const results: GuideResult[] = [];
  for (const entry of scored) {
    const count = perRestaurant.get(entry.restaurant.id) ?? 0;
    if (count >= PER_RESTAURANT) continue;
    perRestaurant.set(entry.restaurant.id, count + 1);
    const { score: _score, effectiveTotal: _total, ...result } = entry;
    void _score;
    void _total;
    results.push(result);
    if (results.length === GUIDE_MAX_RESULTS) break;
  }
  return results;
}
