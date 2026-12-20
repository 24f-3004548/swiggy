import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import {
  POOL_DURATIONS_MINUTES,
  POOL_MAX_CAPACITY,
  POOL_MIN_CAPACITY,
  type PoolChange,
  type PoolCreate,
} from "./types";

export const uuidSchema = z.uuid();

const poolCreateSchema = z.strictObject({
  restaurantId: publicIdSchema,
  hubId: publicIdSchema,
  capacity: z.number().int().min(POOL_MIN_CAPACITY).max(POOL_MAX_CAPACITY),
  durationMinutes: z
    .number()
    .int()
    .refine((value) => (POOL_DURATIONS_MINUTES as readonly number[]).includes(value)),
  requestId: uuidSchema,
});

const poolChangeSchema = z.strictObject({
  version: z.number().int().min(1).max(2_147_483_647),
  requestId: uuidSchema,
});

export function parsePoolCreate(body: unknown): PoolCreate {
  const result = poolCreateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Pools need a restaurant, a hub, 2 to 8 seats, a 5, 10 or 15 minute window and a request ID.",
    );
  }
  return result.data;
}

export function parsePoolChange(body: unknown): PoolChange {
  const result = poolChangeSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError("invalid_request", "Pool changes need the pool version and a request ID.");
  }
  return result.data;
}

export function parsePoolId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_pool", "That pool does not exist.");
  return result.data;
}
