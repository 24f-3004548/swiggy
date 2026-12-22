import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import { GUIDE_QUERY_MAX_LENGTH, type GuideEvent, type GuideRequest } from "./types";

export const intentSchema = z.strictObject({
  budgetPaise: z.number().int().min(2000).max(500_000).nullable(),
  dietary: z.enum(["vegetarian", "eggetarian", "vegan", "jain"]).nullable(),
  categories: z.array(z.string().min(1).max(40)).max(8),
  restaurantIds: z.array(publicIdSchema).max(8),
  terms: z.array(z.string().regex(/^[a-z ]{2,24}$/)).max(8),
  spicy: z.boolean().nullable(),
  highProtein: z.boolean(),
  filling: z.boolean(),
  poolOnly: z.boolean(),
  zeroDelivery: z.boolean(),
  groupSize: z.number().int().min(2).max(8).nullable(),
  hubId: publicIdSchema.nullable(),
  sort: z.enum(["best", "cheapest"]),
  // Added for campus and hub awareness. Optional so intents from older clients still parse.
  campusId: publicIdSchema.nullable().default(null),
  mentionedHubIds: z.array(publicIdSchema).max(16).default([]),
  mealTime: z.enum(["breakfast", "lunch", "dinner", "late"]).nullable().default(null),
  wantsSchedule: z.boolean().default(false),
  desiredTime: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .default(null),
});

const demoPoolSchema = z.strictObject({
  id: z.string().min(1).max(64),
  restaurantId: publicIdSchema,
  hubId: publicIdSchema,
  status: z.enum(["OPEN", "LOCKED", "EXPIRED", "CANCELLED"]),
  participants: z.number().int().min(0).max(8),
  capacity: z.number().int().min(2).max(8),
  closesAt: z.iso.datetime({ offset: true }),
  joined: z.boolean(),
});

const requestSchema = z.strictObject({
  hubId: publicIdSchema,
  query: z.string().trim().min(1).max(GUIDE_QUERY_MAX_LENGTH),
  previous: intentSchema.nullable(),
  requestId: uuidSchema,
  demo: z
    .strictObject({
      pools: z.array(demoPoolSchema).max(20),
      cartRestaurantId: publicIdSchema.nullable(),
    })
    .optional(),
});

export function parseGuideRequest(body: unknown): GuideRequest {
  const result = requestSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      `Ask Food Guide in up to ${GUIDE_QUERY_MAX_LENGTH} characters, with a hub and a request ID.`,
    );
  }
  return result.data;
}

const eventSchema = z.strictObject({
  queryId: uuidSchema,
  action: z.enum(["view_meal", "view_restaurant", "add_to_cart", "review_pool", "join_pool"]),
  itemId: publicIdSchema.nullable(),
});

export function parseGuideEvent(body: unknown): GuideEvent {
  const result = eventSchema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", "That Food Guide action is not valid.");
  return result.data;
}
