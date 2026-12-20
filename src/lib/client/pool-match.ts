/**
 * Pool Match: ranks pools at the student's hub and explains each match.
 * Totals come from `quoteStudent` via `quoteEntries`; nothing is re-priced here.
 */
import type { Restaurant } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import { DIETARY_OPTIONS, satisfiesDietary, type Preferences } from "@/lib/demo/preferences";
import { orderableEntries, quoteEntries, type PricedEntry } from "./cart";
import type { Pool } from "./pool-types";
import type { CartLine, CatalogItem } from "./types";

export type MatchInput = {
  pools: Pool[];
  items: CatalogItem[];
  itemsById: Map<string, CatalogItem>;
  restaurantsById: Map<string, Restaurant>;
  preferences: Pick<Preferences, "dietary" | "budgetPaise">;
  cart: { restaurantId: string | null; lines: CartLine[] } | null;
  nowMs: number;
};

export type PoolMatch = {
  pool: Pool;
  restaurant: Restaurant | undefined;
  /** Joinable and fits cart, diet and budget. */
  compatible: boolean;
  reasons: string[];
  /** Why it can't be joined or doesn't fit, in plain words. */
  blockers: string[];
  /** Complete estimate with this pool's delivery once you're in it. */
  estimatePaise: number | null;
  soloEstimatePaise: number | null;
  /** What the estimate covers: "your cart" or a dish name. */
  estimateLabel: string | null;
  usesCart: boolean;
  score: number;
};

const SHORT_WINDOW_MS = 2 * 60_000;

function dietLabel(preferences: MatchInput["preferences"]) {
  return DIETARY_OPTIONS.find((o) => o.id === preferences.dietary)?.label ?? null;
}

export function matchPools(input: MatchInput): PoolMatch[] {
  const { pools, items, itemsById, restaurantsById, preferences, cart, nowMs } = input;
  const cartRestaurant = cart && cart.lines.length > 0 ? cart.restaurantId : null;
  const diet = dietLabel(preferences);

  const matches = pools
    .filter((pool) => pool.status === "OPEN")
    .map((pool): PoolMatch => {
      const restaurant = restaurantsById.get(pool.restaurantId);
      const remainingMs = Date.parse(pool.closesAt) - nowMs;
      const inPool = pool.joined;
      const participantsIfJoined = inPool ? pool.participants : pool.participants + 1;
      const blockers: string[] = [];
      const reasons: string[] = [];

      if (!inPool && pool.participants >= pool.capacity) blockers.push("Full");
      if (remainingMs <= 0) blockers.push("Joining has closed");
      if (cartRestaurant && cartRestaurant !== pool.restaurantId) {
        blockers.push(`Your cart has items from ${restaurantsById.get(cartRestaurant)?.name ?? "another restaurant"}`);
      }

      const usesCart = cartRestaurant === pool.restaurantId;
      let entries: PricedEntry[] = [];
      let estimateLabel: string | null = null;
      if (usesCart && cart) {
        entries = orderableEntries(cart.lines, itemsById);
        estimateLabel = "Your cart";
      } else {
        const eligible = items.filter(
          (item) =>
            item.restaurantId === pool.restaurantId &&
            item.available &&
            (preferences.dietary === null || satisfiesDietary(item.dietary, preferences.dietary)),
        );
        if (eligible.length === 0) {
          blockers.push(diet ? `No ${diet.toLowerCase()} dishes available` : "Nothing available right now");
        } else {
          const cheapest = eligible.reduce((best, item) => {
            const a = quoteEntries([{ item, quantity: 1 }])?.totalPaise ?? Infinity;
            const b = quoteEntries([{ item: best, quantity: 1 }])?.totalPaise ?? Infinity;
            return a < b ? item : best;
          });
          entries = [{ item: cheapest, quantity: 1 }];
          estimateLabel = cheapest.name;
        }
      }

      const pooled = entries.length > 0 ? quoteEntries(entries, participantsIfJoined) : null;
      const solo = entries.length > 0 ? quoteEntries(entries, 1) : null;
      const estimatePaise = pooled?.totalPaise ?? null;
      const soloEstimatePaise = solo?.totalPaise ?? null;

      if (preferences.budgetPaise !== null && estimatePaise !== null && estimatePaise > preferences.budgetPaise) {
        blockers.push(`Over your ${formatRupees(preferences.budgetPaise)} budget`);
      }

      if (usesCart) reasons.push("Same restaurant as your cart");
      if (diet && !usesCart && estimateLabel) reasons.push(`Has ${diet.toLowerCase()} dishes`);
      if (estimatePaise !== null && estimateLabel) {
        const what = usesCart ? "Your cart" : estimateLabel;
        reasons.push(
          preferences.budgetPaise !== null && estimatePaise <= preferences.budgetPaise
            ? `${what} est. ${formatRupees(estimatePaise)}, within your ${formatRupees(preferences.budgetPaise)} budget`
            : `${what} est. ${formatRupees(estimatePaise)} with pool delivery`,
        );
      }
      const savings =
        estimatePaise !== null && soloEstimatePaise !== null ? soloEstimatePaise - estimatePaise : 0;
      if (savings > 0) reasons.push(`${formatRupees(savings)} less delivery than ordering solo`);
      if (remainingMs > SHORT_WINDOW_MS) reasons.push(`${Math.floor(remainingMs / 60_000)} min left to join`);

      const compatible = blockers.length === 0;
      const score =
        (compatible ? 10_000 : 0) +
        (usesCart ? 2_000 : 0) +
        savings / 100 -
        (estimatePaise ?? 0) / 1_000 -
        (remainingMs < SHORT_WINDOW_MS ? 500 : 0);

      return {
        pool,
        restaurant,
        compatible,
        reasons: compatible ? reasons : [],
        blockers,
        estimatePaise,
        soloEstimatePaise,
        estimateLabel,
        usesCart,
        score,
      };
    });

  return matches.sort((a, b) => b.score - a.score || a.pool.closesAt.localeCompare(b.pool.closesAt));
}
