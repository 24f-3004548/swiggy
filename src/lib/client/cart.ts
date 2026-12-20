/**
 * Client-side cart helpers. Pricing itself lives in `@/lib/pricing`; this
 * module only sums per-line charges and hands them to `quoteStudent`.
 */
import { z } from "zod";
import { quoteStudent, type Quote } from "@/lib/pricing";
import type { CartLine, CatalogItem } from "./types";

/** Solo ordering: one participant until pool membership exists. */
export const SOLO_PARTICIPANTS = 1;
export const MAX_LINE_QUANTITY = 10;

type Priced = Pick<CatalogItem, "pricePaise" | "packagingPaise" | "taxPaise">;

export type PricedEntry = { item: Priced; quantity: number };

/** Sums per-line charges and quotes them for `participants` students. */
export function quoteEntries(entries: PricedEntry[], participants: number = SOLO_PARTICIPANTS): Quote | null {
  if (entries.length === 0) return null;
  let subtotalPaise = 0;
  let packagingPaise = 0;
  let taxPaise = 0;
  for (const { item, quantity } of entries) {
    subtotalPaise += item.pricePaise * quantity;
    packagingPaise += item.packagingPaise * quantity;
    taxPaise += item.taxPaise * quantity;
  }
  try {
    return quoteStudent({
      participants,
      subtotalPaise,
      packagingPaise,
      taxPaise,
      discountPaise: 0,
    });
  } catch (error) {
    // quoteStudent rejects unsafe or invalid sums; show "estimate unavailable" instead.
    if (error instanceof RangeError || error instanceof TypeError) return null;
    throw error;
  }
}

/** Complete solo estimate for one unit, used by the budget filter. */
export function soloEstimate(item: Priced): Quote | null {
  return quoteEntries([{ item, quantity: 1 }]);
}

/** Demo quote: only lines whose items are in the catalog and available count. */
export function quoteDemoLines(lines: CartLine[], itemsById: Map<string, CatalogItem>): Quote | null {
  return quoteEntries(orderableEntries(lines, itemsById));
}

export function orderableEntries(lines: CartLine[], itemsById: Map<string, CatalogItem>): PricedEntry[] {
  return lines.flatMap((line) => {
    const item = itemsById.get(line.itemId);
    return item && item.available ? [{ item, quantity: line.quantity }] : [];
  });
}

export function withQuantity(lines: CartLine[], itemId: string, quantity: number): CartLine[] {
  const clamped = Math.max(0, Math.min(MAX_LINE_QUANTITY, Math.trunc(quantity)));
  const exists = lines.some((line) => line.itemId === itemId);
  if (clamped === 0) return lines.filter((line) => line.itemId !== itemId);
  if (!exists) return [...lines, { itemId, quantity: clamped }];
  return lines.map((line) => (line.itemId === itemId ? { ...line, quantity: clamped } : line));
}

export function countItems(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

// ---- Demo persistence (one cart per hub, this browser only) ----

export const DEMO_CART_PREFIX = "quad:demo-cart:";

export function demoCartKey(hubId: string) {
  return `${DEMO_CART_PREFIX}${hubId}`;
}

export type StoredDemoCart = { restaurantId: string | null; lines: CartLine[]; version: number };

const storedCart = z.object({
  v: z.literal(1),
  restaurantId: z.string().nullable(),
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
      }),
    )
    .max(50),
  version: z.number().int().nonnegative(),
});

export const EMPTY_DEMO_CART: StoredDemoCart = { restaurantId: null, lines: [], version: 0 };

export function parseDemoCart(raw: string | null): { cart: StoredDemoCart; invalid: boolean } {
  if (raw === null) return { cart: EMPTY_DEMO_CART, invalid: false };
  try {
    const parsed = storedCart.safeParse(JSON.parse(raw));
    if (!parsed.success) return { cart: EMPTY_DEMO_CART, invalid: true };
    const { restaurantId, lines, version } = parsed.data;
    const unique = new Set(lines.map((line) => line.itemId)).size === lines.length;
    if (!unique || (lines.length > 0) !== (restaurantId !== null)) {
      return { cart: EMPTY_DEMO_CART, invalid: true };
    }
    return { cart: { restaurantId, lines, version }, invalid: false };
  } catch {
    return { cart: EMPTY_DEMO_CART, invalid: true };
  }
}

export function serializeDemoCart(cart: StoredDemoCart): string {
  return JSON.stringify({ v: 1, ...cart });
}
