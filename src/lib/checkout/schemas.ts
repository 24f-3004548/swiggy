import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import {
  MAX_PORTIONS,
  type PickupCollect,
  type PickupUpdate,
  type QuoteAction,
  type SharedClaim,
  type SplitVote,
  type VersionAction,
} from "./types";

const version = z.number().int().min(1).max(2_147_483_647);

const schemas = {
  vote: z.strictObject({ equal: z.boolean(), version, requestId: uuidSchema }),
  shared: z.strictObject({
    itemId: publicIdSchema,
    portions: z.number().int().min(0).max(MAX_PORTIONS),
    version,
    requestId: uuidSchema,
  }),
  quote: z.strictObject({ quoteVersion: version, requestId: uuidSchema }),
  version: z.strictObject({ version, requestId: uuidSchema }),
  pickup: z
    .strictObject({
      assistance: z.enum(["NONE", "STEP_FREE", "STAFF_HANDOFF", "ALTERNATE_HUB"]),
      alternateHubId: publicIdSchema.nullable(),
      requestId: uuidSchema,
    })
    .refine((body) => (body.assistance === "ALTERNATE_HUB") === (body.alternateHubId !== null)),
  // Format is checked by the database so wrong-format codes still count as attempts.
  collect: z.strictObject({ code: z.string().max(12), requestId: uuidSchema }),
  acknowledge: z.strictObject({ requestId: uuidSchema.optional() }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseVote = (body: unknown): SplitVote =>
  parse(schemas.vote, body, "Send equal as true or false with the checkout version and a request ID.");
export const parseSharedClaim = (body: unknown): SharedClaim =>
  parse(schemas.shared, body, `Portions must be a whole number from 0 to ${MAX_PORTIONS}.`);
export const parseQuoteAction = (body: unknown): QuoteAction =>
  parse(schemas.quote, body, "Send the quote version you reviewed and a request ID.");
export const parseVersionAction = (body: unknown): VersionAction =>
  parse(schemas.version, body, "Send the checkout version and a request ID.");
export const parsePickupUpdate = (body: unknown): PickupUpdate =>
  parse(schemas.pickup, body, "Choose a pickup option. An alternate hub needs a hub ID.");
export const parsePickupCollect = (body: unknown): PickupCollect =>
  parse(schemas.collect, body, "Enter the six-digit pickup code.");

/** Accepts `{}` or `{ requestId }`; acknowledging is idempotent. */
export const parseAcknowledge = (body: unknown): { requestId?: string } =>
  parse(schemas.acknowledge, body, "Send an empty body or a request ID.");

export function parseOrderId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_order", "That order does not exist.");
  return result.data;
}

export function parseCheckoutPoolId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_checkout", "That checkout does not exist.");
  return result.data;
}
