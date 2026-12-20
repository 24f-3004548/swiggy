import { z } from "zod";
import { quoteStudent, type FeeSchedule, type Quote } from "@/lib/pricing";
import type { CartLine, CartUpdate, CatalogItem } from "./types";
import { MarketplaceError } from "./errors";

/** Highest quantity of one item in a single cart. Mirrored in the database. */
export const MAX_LINE_QUANTITY = 20;
/** Highest number of distinct items in a single cart. Mirrored in the database. */
export const MAX_CART_LINES = 30;

export const publicIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const lineSchema = z.strictObject({
  itemId: publicIdSchema,
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
});

export const cartUpdateSchema = z.strictObject({
  hubId: publicIdSchema,
  version: z.number().int().min(0).max(2_147_483_647),
  lines: z
    .array(lineSchema)
    .max(MAX_CART_LINES)
    .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, {
      message: "Each item may appear only once",
    }),
});

/** Parses an untrusted cart body. Unknown keys such as prices are rejected. */
export function parseCartUpdate(body: unknown): CartUpdate {
  const result = cartUpdateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Cart updates need a hub, a version and whole-number quantities from 1 to 20.",
    );
  }
  return result.data;
}

/**
 * Checks complete cart lines against trusted catalog records for one hub and
 * returns the single restaurant they belong to, or null for an empty cart.
 */
export function resolveCartRestaurant(
  lines: readonly CartLine[],
  catalogItems: readonly CatalogItem[],
  servedRestaurantIds: ReadonlySet<string>,
): string | null {
  const byId = new Map(catalogItems.map((item) => [item.id, item]));
  let restaurantId: string | null = null;
  for (const line of lines) {
    const item = byId.get(line.itemId);
    if (!item) {
      throw new MarketplaceError("unknown_item", "One of these items is no longer on the menu.");
    }
    if (!servedRestaurantIds.has(item.restaurantId)) {
      throw new MarketplaceError("hub_not_served", "That restaurant does not deliver to this hub.");
    }
    if (!item.available) {
      throw new MarketplaceError("item_unavailable", `${item.name} is unavailable right now.`);
    }
    if (restaurantId !== null && restaurantId !== item.restaurantId) {
      throw new MarketplaceError("mixed_restaurants", "A cart can hold items from one restaurant.");
    }
    restaurantId = item.restaurantId;
  }
  return restaurantId;
}

function multiplyPaise(paise: number, quantity: number): number {
  const product = paise * quantity;
  if (!Number.isSafeInteger(product)) {
    throw new RangeError("line amount exceeds the safe integer range");
  }
  return product;
}

/**
 * Single-student estimate for complete cart lines using trusted item prices.
 * Charges are quantity-adjusted before `quoteStudent` adds delivery once.
 * Returns null for an empty cart.
 */
export function quoteCart(
  lines: readonly CartLine[],
  items: readonly Pick<CatalogItem, "id" | "pricePaise" | "packagingPaise" | "taxPaise">[],
  schedule?: FeeSchedule,
): Quote | null {
  if (lines.length === 0) return null;
  const byId = new Map(items.map((item) => [item.id, item]));
  let subtotalPaise = 0;
  let packagingPaise = 0;
  let taxPaise = 0;
  for (const line of lines) {
    const item = byId.get(line.itemId);
    if (!item) throw new RangeError(`no price for item ${line.itemId}`);
    subtotalPaise += multiplyPaise(item.pricePaise, line.quantity);
    packagingPaise += multiplyPaise(item.packagingPaise, line.quantity);
    taxPaise += multiplyPaise(item.taxPaise, line.quantity);
  }
  // quoteStudent rejects any running sum that left the safe integer range.
  return quoteStudent(
    { participants: 1, subtotalPaise, packagingPaise, taxPaise, discountPaise: 0 },
    schedule,
  );
}
