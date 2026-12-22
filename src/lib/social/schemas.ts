import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import {
  REPORT_DETAILS_MAX,
  type BlockCreate,
  type DineChange,
  type ReportCreate,
  type SocialSettingsPatch,
} from "./types";

const version = z.number().int().min(1).max(2_147_483_647);
const category = z.enum(["harassment", "unsafe", "spam", "impersonation", "other"]);
const details = z.string().trim().max(REPORT_DETAILS_MAX);

const schemas = {
  settings: z
    .strictObject({
      enabled: z.boolean().optional(),
      discoverable: z.boolean().optional(),
      openSeatVisible: z.boolean().optional(),
      showInCircles: z.boolean().optional(),
      version,
      requestId: uuidSchema,
    })
    .refine(
      (body) =>
        body.enabled !== undefined ||
        body.discoverable !== undefined ||
        body.openSeatVisible !== undefined ||
        body.showInCircles !== undefined,
    ),
  block: z.strictObject({ socialId: uuidSchema, requestId: uuidSchema }),
  report: z.discriminatedUnion("targetType", [
    z.strictObject({ targetType: z.literal("user"), targetId: uuidSchema, category, details, requestId: uuidSchema }),
    z.strictObject({ targetType: z.literal("event"), targetId: publicIdSchema, category, details, requestId: uuidSchema }),
    z.strictObject({ targetType: z.literal("circle"), targetId: publicIdSchema, category, details, requestId: uuidSchema }),
  ]),
  dine: z.strictObject({ requestId: uuidSchema }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseSettingsPatch = (body: unknown): SocialSettingsPatch =>
  parse(schemas.settings, body, "Change at least one setting and send the settings version and a request ID.");
export const parseBlockCreate = (body: unknown): BlockCreate =>
  parse(schemas.block, body, "Choose a person to block and send a request ID.");
export const parseReportCreate = (body: unknown): ReportCreate =>
  parse(
    schemas.report,
    body,
    `Choose what you are reporting and a category. Details can be up to ${REPORT_DETAILS_MAX} characters.`,
  );
export const parseDineChange = (body: unknown): DineChange =>
  parse(schemas.dine, body, "Send a request ID.");

export function parseSocialId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_person", "That person could not be found.");
  return result.data;
}

export function parseEventId(id: string): string {
  const result = publicIdSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_event", "That meal could not be found.");
  return result.data;
}

export function parseHubId(hubId: string | null, message: string): string {
  const result = publicIdSchema.safeParse(hubId);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}
