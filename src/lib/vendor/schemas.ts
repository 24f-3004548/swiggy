import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import type { BatchStatusUpdate, BatchUnavailable, MenuAvailability } from "./types";

const version = z.number().int().min(1).max(2_147_483_647);

const schemas = {
  availability: z.strictObject({ available: z.boolean(), version, requestId: uuidSchema }),
  status: z.strictObject({
    status: z.enum(["new", "accepted", "preparing", "ready_for_dispatch"]),
    version,
    requestId: uuidSchema,
  }),
  unavailable: z.strictObject({ itemId: publicIdSchema, version, requestId: uuidSchema }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseMenuAvailability = (body: unknown): MenuAvailability =>
  parse(schemas.availability, body, "Send available as true or false with the item version and a request ID.");
export const parseBatchStatusUpdate = (body: unknown): BatchStatusUpdate =>
  parse(schemas.status, body, "Choose a batch status and send the batch version with a request ID.");
export const parseBatchUnavailable = (body: unknown): BatchUnavailable =>
  parse(schemas.unavailable, body, "Choose an item and send the batch version with a request ID.");

export function parseBatchId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_batch", "That batch could not be found.");
  return result.data;
}

export function parseMenuItemId(id: string): string {
  const result = publicIdSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_item", "That item could not be found.");
  return result.data;
}

/** Optional `?restaurantId` selecting one of a vendor's restaurants; null picks the default. */
export function parseRestaurantQuery(request: Request): string | null {
  const value = new URL(request.url).searchParams.get("restaurantId");
  if (value === null) return null;
  const result = publicIdSchema.safeParse(value);
  if (!result.success) throw new MarketplaceError("invalid_request", "That restaurant ID is not valid.");
  return result.data;
}
