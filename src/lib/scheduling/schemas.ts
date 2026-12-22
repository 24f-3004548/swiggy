import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import type { CapacityDelay } from "@/lib/operations/types";
import { uuidSchema } from "@/lib/pools/schemas";
import type { ReservationChange, ReservationCreate, ReservationResponse } from "./types";

/** Highest quantity and line count in one Zero-Wait reservation. Mirrored in the database. */
export const MAX_RESERVATION_QUANTITY = 10;
export const MAX_RESERVATION_LINES = 10;

export const versionSchema = z.number().int().min(1).max(2_147_483_647);

/** A real calendar date written as YYYY-MM-DD. */
export const campusDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });

const slotQuerySchema = z.strictObject({
  hubId: publicIdSchema,
  restaurantId: publicIdSchema,
  date: campusDateSchema,
});

const lineSchema = z.strictObject({
  itemId: publicIdSchema,
  quantity: z.number().int().min(1).max(MAX_RESERVATION_QUANTITY),
});

const schemas = {
  create: z.strictObject({
    slotId: uuidSchema,
    hubId: publicIdSchema,
    restaurantId: publicIdSchema,
    lines: z
      .array(lineSchema)
      .min(1)
      .max(MAX_RESERVATION_LINES)
      .refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length),
    requestId: uuidSchema,
  }),
  change: z.strictObject({ version: versionSchema, requestId: uuidSchema }),
  response: z.strictObject({ accept: z.boolean(), version: versionSchema, requestId: uuidSchema }),
  delay: z.strictObject({
    minutes: z.number().int().min(0).max(120),
    reason: z.string().trim().min(3).max(160),
    version: versionSchema,
    requestId: uuidSchema,
  }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export type SlotQuery = { hubId: string; restaurantId: string; date: string };

export function parseSlotQuery(params: URLSearchParams): SlotQuery {
  const query = Object.fromEntries(params.entries());
  return parse(slotQuerySchema, query, "Choose a hub, a restaurant and a date as YYYY-MM-DD.");
}

export const parseReservationCreate = (body: unknown): ReservationCreate =>
  parse(
    schemas.create,
    body,
    `Reservations need a window, a hub, a restaurant, 1 to ${MAX_RESERVATION_LINES} different items of 1 to ${MAX_RESERVATION_QUANTITY} each and a request ID.`,
  );
export const parseReservationChange = (body: unknown): ReservationChange =>
  parse(schemas.change, body, "Send the reservation version and a request ID.");
export const parseReservationResponse = (body: unknown): ReservationResponse =>
  parse(schemas.response, body, "Send accept as true or false with the reservation version and a request ID.");
export const parseCapacityDelay = (body: unknown): CapacityDelay =>
  parse(schemas.delay, body, "Delays need 0 to 120 minutes, a reason of 3 to 160 characters, the version and a request ID.");

export function parseReservationId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_reservation", "That reservation does not exist.");
  return result.data;
}

export function parseWindowId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_entity", "That pickup window does not exist.");
  return result.data;
}
