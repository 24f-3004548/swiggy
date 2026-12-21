/**
 * Deterministic AutoSplit. Pure and framework-free so the browser demo and the
 * server share one algorithm. The database implements the same rules
 * (quad_private.allocate and quad_private.compute_quote) and is authoritative
 * for accounts; tests/unit/checkout and supabase/tests cross-check the two.
 *
 * Rounding: every allocation uses the largest-remainder method. Leftover paise
 * go to the largest fractional remainders, ties broken by participant ID in
 * ascending order. Sums are always exact and no share is negative.
 */
import type { Share, ShareLine, SplitMode } from "./types";

export type PricedLine = {
  itemId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  unitPackagingPaise: number;
  unitTaxPaise: number;
};

export type AutoSplitInput = {
  mode: SplitMode;
  participants: { id: string; lines: PricedLine[] }[];
  /** Portions per participant ID. Zero or missing means not claimed. */
  sharedDishes: (PricedLine & { portions: Record<string, number> })[];
  discountPaise: number;
  deliveryFeePerStudentPaise: number;
};

export type AutoSplitResult = {
  orderTotalPaise: number;
  totals: Omit<Share, "lines" | "roundingPaise">;
  shares: Record<string, Share>;
};

function assertPaise(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a nonnegative safe integer, received ${String(value)}`);
  }
}

function product(a: number, b: number, label: string): number {
  const value = a * b;
  assertPaise(value, label);
  return value;
}

export type Allocation = { share: number; bumped: boolean };

/**
 * Splits `amount` paise in proportion to positive integer weights. Shares
 * are floor(amount × w / W) plus one paisa for the `amount − Σ floor`
 * largest remainders, ties broken by ascending ID.
 */
export function allocate(
  amount: number,
  weights: readonly { id: string; weight: number }[],
): Map<string, Allocation> {
  assertPaise(amount, "amount");
  if (weights.length === 0) throw new RangeError("allocation needs at least one weight");
  let total = BigInt(0);
  for (const { weight } of weights) {
    if (!Number.isSafeInteger(weight) || weight <= 0) {
      throw new RangeError(`weights must be positive safe integers, received ${String(weight)}`);
    }
    total += BigInt(weight);
  }
  const big = BigInt(amount);
  const rows = weights.map(({ id, weight }) => {
    const numerator = big * BigInt(weight);
    return { id, floor: numerator / total, remainder: numerator % total };
  });
  const leftover = Number(big - rows.reduce((sum, row) => sum + row.floor, BigInt(0)));
  const order = [...rows].sort((a, b) =>
    a.remainder === b.remainder ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.remainder > b.remainder ? -1 : 1,
  );
  const bumped = new Set(order.slice(0, leftover).map((row) => row.id));
  return new Map(
    rows.map((row) => [row.id, { share: Number(row.floor) + (bumped.has(row.id) ? 1 : 0), bumped: bumped.has(row.id) }]),
  );
}

type Working = Omit<Share, "totalPaise">;

function emptyShare(): Working {
  return {
    lines: [],
    itemsPaise: 0,
    sharedPaise: 0,
    discountPaise: 0,
    packagingPaise: 0,
    taxPaise: 0,
    deliveryPaise: 0,
    roundingPaise: 0,
  };
}

function finish(share: Working): Share {
  const totalPaise =
    share.itemsPaise + share.sharedPaise + share.packagingPaise + share.taxPaise + share.deliveryPaise -
    share.discountPaise;
  assertPaise(totalPaise, "share total");
  return { ...share, totalPaise };
}

/** Itemized allocation. Also supplies the per-line view used in equal mode. */
function itemized(input: AutoSplitInput, ids: string[]): Map<string, Working> {
  const shares = new Map(ids.map((id) => [id, emptyShare()]));

  for (const participant of input.participants) {
    const share = shares.get(participant.id)!;
    for (const line of participant.lines) {
      const amount = product(line.unitPricePaise, line.quantity, "line price");
      share.itemsPaise += amount;
      share.packagingPaise += product(line.unitPackagingPaise, line.quantity, "line packaging");
      share.taxPaise += product(line.unitTaxPaise, line.quantity, "line tax");
      share.lines.push({
        itemId: line.itemId,
        name: line.name,
        quantity: line.quantity,
        kind: "OWN",
        portions: null,
        totalPortions: null,
        amountPaise: amount,
      });
    }
  }

  for (const dish of input.sharedDishes) {
    const weights = ids
      .map((id) => ({ id, weight: dish.portions[id] ?? 0 }))
      .filter((entry) => entry.weight > 0);
    if (weights.length === 0) throw new RangeError(`shared dish ${dish.itemId} has no portions`);
    const totalPortions = weights.reduce((sum, entry) => sum + entry.weight, 0);
    const price = allocate(product(dish.unitPricePaise, dish.quantity, "dish price"), weights);
    const packaging = allocate(product(dish.unitPackagingPaise, dish.quantity, "dish packaging"), weights);
    const tax = allocate(product(dish.unitTaxPaise, dish.quantity, "dish tax"), weights);
    for (const { id, weight } of weights) {
      const share = shares.get(id)!;
      const parts = [price.get(id)!, packaging.get(id)!, tax.get(id)!];
      share.sharedPaise += parts[0].share;
      share.packagingPaise += parts[1].share;
      share.taxPaise += parts[2].share;
      share.roundingPaise += parts.filter((part) => part.bumped).length;
      share.lines.push({
        itemId: dish.itemId,
        name: dish.name,
        quantity: dish.quantity,
        kind: "SHARED",
        portions: weight,
        totalPortions,
        amountPaise: parts[0].share,
      });
    }
  }

  // Discounts follow food spend: each student's own items plus shared portions.
  if (input.discountPaise > 0) {
    const weights = ids
      .map((id) => ({ id, weight: shares.get(id)!.itemsPaise + shares.get(id)!.sharedPaise }))
      .filter((entry) => entry.weight > 0);
    const food = weights.reduce((sum, entry) => sum + entry.weight, 0);
    if (input.discountPaise > food) throw new RangeError("discount exceeds the food subtotal");
    for (const [id, part] of allocate(input.discountPaise, weights)) {
      const share = shares.get(id)!;
      share.discountPaise = part.share;
      if (part.bumped) share.roundingPaise += 1;
    }
  }

  // Each student pays the per-student delivery fee once. No rounding needed.
  for (const share of shares.values()) share.deliveryPaise = input.deliveryFeePerStudentPaise;
  return shares;
}

/**
 * Equal split along a cumulative path: food, +packaging, +tax, +delivery,
 * −discount. Each component is the difference of equal allocations of the
 * running totals, so components sum exactly, totals differ by at most one
 * paisa, and no component is negative.
 */
function equal(order: AutoSplitResult["totals"], ids: string[], lines: Map<string, ShareLine[]>): Map<string, Working> {
  const weights = ids.map((id) => ({ id, weight: 1 }));
  const food = order.itemsPaise + order.sharedPaise;
  const steps = [food, food + order.packagingPaise, food + order.packagingPaise + order.taxPaise];
  const gross = steps[2] + order.deliveryPaise;
  const net = gross - order.discountPaise;
  const [f, p, t, g, n] = [...steps, gross, net].map((amount) => allocate(amount, weights));
  const floorShare = Math.floor(net / ids.length);
  return new Map(
    ids.map((id) => {
      const at = (step: Map<string, Allocation>) => step.get(id)!.share;
      return [
        id,
        {
          lines: lines.get(id) ?? [],
          itemsPaise: at(f),
          sharedPaise: 0,
          packagingPaise: at(p) - at(f),
          taxPaise: at(t) - at(p),
          deliveryPaise: at(g) - at(t),
          discountPaise: at(g) - at(n),
          roundingPaise: at(n) - floorShare,
        },
      ];
    }),
  );
}

export function autoSplit(input: AutoSplitInput): AutoSplitResult {
  assertPaise(input.discountPaise, "discountPaise");
  assertPaise(input.deliveryFeePerStudentPaise, "deliveryFeePerStudentPaise");
  const ids = input.participants.map((participant) => participant.id).sort();
  if (ids.length === 0) throw new RangeError("a split needs at least one participant");
  if (new Set(ids).size !== ids.length) throw new RangeError("participant IDs must be unique");

  const byItem = itemized(input, ids);
  const sum = (key: keyof Omit<Working, "lines">) =>
    [...byItem.values()].reduce((total, share) => total + share[key], 0);
  const totals = {
    itemsPaise: sum("itemsPaise"),
    sharedPaise: sum("sharedPaise"),
    discountPaise: sum("discountPaise"),
    packagingPaise: sum("packagingPaise"),
    taxPaise: sum("taxPaise"),
    deliveryPaise: sum("deliveryPaise"),
    totalPaise: 0,
  };
  totals.totalPaise =
    totals.itemsPaise + totals.sharedPaise + totals.packagingPaise + totals.taxPaise + totals.deliveryPaise -
    totals.discountPaise;

  const working =
    input.mode === "EQUAL"
      ? equal(totals, ids, new Map([...byItem].map(([id, share]) => [id, share.lines])))
      : byItem;
  const shares = Object.fromEntries(ids.map((id) => [id, finish(working.get(id)!)]));
  return { orderTotalPaise: totals.totalPaise, totals, shares };
}

export type Offer = { label: string; minSubtotalPaise: number; discountPaise: number };

/** Simulated restaurant offers on pooled orders. Mirrored in public.restaurant_offers. */
export const DEMO_OFFERS: Readonly<Record<string, Offer>> = {
  "midnight-biryani": { label: "Simulated offer: ₹50 off pool orders from ₹400", minSubtotalPaise: 40000, discountPaise: 5000 },
  "campus-dosa-co": { label: "Simulated offer: ₹30 off pool orders from ₹250", minSubtotalPaise: 25000, discountPaise: 3000 },
};

/** Order-level discount for a food subtotal, never more than the subtotal. */
export function offerDiscount(
  restaurantId: string,
  foodSubtotalPaise: number,
): { label: string; discountPaise: number } | null {
  assertPaise(foodSubtotalPaise, "foodSubtotalPaise");
  const offer = DEMO_OFFERS[restaurantId];
  if (!offer || foodSubtotalPaise < offer.minSubtotalPaise) return null;
  return { label: offer.label, discountPaise: Math.min(offer.discountPaise, foodSubtotalPaise) };
}
