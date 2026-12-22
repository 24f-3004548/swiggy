import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import type { BagCollect, BagRecover, BagVerify } from "./types";

const schemas = {
  // Format is checked by the database so wrong-format codes still count as attempts.
  verify: z.strictObject({ code: z.string().max(12), requestId: uuidSchema }),
  recover: z.strictObject({ reason: z.string().trim().min(3).max(200), requestId: uuidSchema }),
  collect: z.strictObject({ requestId: uuidSchema }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseBagVerify = (body: unknown): BagVerify =>
  parse(schemas.verify, body, "Enter the pickup code the student shows you.");
export const parseBagRecover = (body: unknown): BagRecover =>
  parse(schemas.recover, body, "Give a reason of 3 to 200 characters and a request ID.");
export const parseBagCollect = (body: unknown): BagCollect =>
  parse(schemas.collect, body, "Send a request ID.");

export function parseBagId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_bag", "That bag could not be found at your hubs.");
  return result.data;
}

export function parseHubId(id: string): string {
  const result = publicIdSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_hub", "That hub could not be found.");
  return result.data;
}
