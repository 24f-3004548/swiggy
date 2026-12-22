import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import type { CircleChange, CircleHide } from "./types";

const schemas = {
  change: z.strictObject({ requestId: uuidSchema }),
  hide: z.strictObject({ hidden: z.boolean(), requestId: uuidSchema }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseCircleChange = (body: unknown): CircleChange => parse(schemas.change, body, "Send a request ID.");
export const parseCircleHide = (body: unknown): CircleHide =>
  parse(schemas.hide, body, "Send hidden as true or false with a request ID.");

export function parseCircleId(id: string): string {
  const result = publicIdSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_circle", "That circle could not be found.");
  return result.data;
}

/** Circles are always read in the context of the viewer's hub. */
export function parseCircleHubId(hubId: string | null): string {
  const result = publicIdSchema.safeParse(hubId);
  if (!result.success) throw new MarketplaceError("invalid_request", "Choose a hub to see its circles.");
  return result.data;
}
