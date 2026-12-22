import { z } from "zod";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import type { ReportStatus } from "@/lib/social/types";
import type { ModerationAction, ModerationUpdate } from "./types";

const version = z.number().int().min(1).max(2_147_483_647);
const status = z.enum(["open", "reviewing", "resolved"]);

const schemas = {
  update: z.strictObject({
    status,
    resolutionNote: z.string().trim().max(1000).nullable(),
    version,
    requestId: uuidSchema,
  }),
  action: z.strictObject({
    reportId: uuidSchema,
    action: z.enum(["hide_event", "hide_circle", "restrict_person"]),
    note: z.string().trim().min(3).max(1000),
    requestId: uuidSchema,
  }),
  page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseModerationUpdate = (body: unknown): ModerationUpdate =>
  parse(schemas.update, body, "Choose a status. Notes can be up to 1000 characters.");
export const parseModerationAction = (body: unknown): ModerationAction =>
  parse(schemas.action, body, "Choose an action and add a note of 3 to 1000 characters.");

export type ReportListQuery = { status: ReportStatus | null; page: number };

/** `status` may be omitted or "all"; `page` defaults to 1. */
export function parseReportListQuery(params: URLSearchParams): ReportListQuery {
  const rawStatus = params.get("status");
  const rawPage = params.get("page");
  let parsedStatus: ReportStatus | null = null;
  if (rawStatus !== null && rawStatus !== "" && rawStatus !== "all") {
    parsedStatus = parse(status, rawStatus, "Filter by open, reviewing or resolved.");
  }
  const page = rawPage === null ? 1 : parse(schemas.page, rawPage, "Page must be a whole number from 1.");
  return { status: parsedStatus, page };
}

export function parseReportId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_report", "That report could not be found.");
  return result.data;
}
