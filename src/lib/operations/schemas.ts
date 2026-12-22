import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import type {
  AdminEntity,
  AdminPatch,
  EscalationCreate,
  FeatureFlagKey,
  FeedbackCreate,
  FeeRuleCreate,
  IncidentCreate,
  ListQuery,
  TaskUpdate,
} from "./types";

/**
 * Request validation for campus administration and ambassador routes
 * (issue #13). Mirrors the database checks so bad input fails fast with a
 * clear message; the database remains the authority on role, scope and
 * version.
 */

export const ADMIN_ENTITIES = [
  "campuses",
  "hubs",
  "restaurants",
  "fee-rules",
  "flags",
  "capacity",
  "incidents",
] as const satisfies readonly AdminEntity[];

/** Status values per entity, from the row types. */
export const ENTITY_STATUSES = {
  campuses: ["active", "onboarding", "paused"],
  hubs: ["open", "paused", "closed"],
  restaurants: ["live", "paused", "offboarded"],
  "fee-rules": ["draft", "active", "retired"],
  flags: ["on", "off"],
  capacity: ["open", "full", "paused", "delayed"],
  incidents: ["open", "investigating", "resolved"],
} as const satisfies Record<AdminEntity, readonly string[]>;

const FLAG_KEYS = [
  "social_discovery",
  "zero_wait",
  "routines",
  "food_guide_live",
  "staff_pickup",
] as const satisfies readonly FeatureFlagKey[];

const SEVERITIES = ["low", "medium", "high"] as const;
const FEEDBACK_CATEGORIES = ["signage", "wait", "accessibility", "cleanliness", "other"] as const;

const versionSchema = z.number().int().min(1).max(2_147_483_647);
const name = (max: number) => z.string().trim().min(1).max(max);
const summary = z.string().trim().min(3).max(160);

/** Four whole-paise amounts for 1, 2, 3 and 4+ participants that never increase. */
const feeScheduleSchema = z
  .tuple([
    z.number().int().min(0).max(20_000),
    z.number().int().min(0).max(20_000),
    z.number().int().min(0).max(20_000),
    z.number().int().min(0).max(20_000),
  ])
  .refine(([a, b, c, d]) => a >= b && b >= c && c >= d, "Fee amounts must never increase.");

const effectiveFromSchema = z.iso.datetime({ offset: true });

export function isAdminEntity(value: string): value is AdminEntity {
  return (ADMIN_ENTITIES as readonly string[]).includes(value);
}

/** Throws unknown_entity for anything outside the seven admin lists. */
export function parseAdminEntity(value: string): AdminEntity {
  if (!isAdminEntity(value)) throw new MarketplaceError("unknown_entity", "That list does not exist.");
  return value;
}

// ── Lists ────────────────────────────────────────────────────────────────────

const pageSchema = z.coerce.number().int().min(1).max(100_000);
const pageSizeSchema = z.coerce.number().int().min(1).max(100);

function listSchema(entity: AdminEntity) {
  return z.strictObject({
    q: z.string().trim().max(80).optional(),
    status: z.enum(ENTITY_STATUSES[entity]).optional(),
    sort: z.string().regex(/^[A-Za-z]{1,30}$/).optional(),
    dir: z.enum(["asc", "desc"]).optional(),
    page: pageSchema.optional(),
    pageSize: pageSizeSchema.optional(),
  });
}

function searchObject(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of params) {
    if (key in out) throw new MarketplaceError("invalid_request", `Use ${key} once.`);
    out[key] = value;
  }
  return out;
}

export function parseListQuery(entity: AdminEntity, params: URLSearchParams): ListQuery {
  const result = listSchema(entity).safeParse(searchObject(params));
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Filters take a search of up to 80 characters, a known status, a sort field, asc or desc, a page and a page size of 1 to 100.",
    );
  }
  const { q, ...rest } = result.data;
  return { ...rest, q: q === "" ? undefined : q };
}

/** Audit entity ids are public ids, UUIDs or `<campusId>:<flagKey>`. */
const auditEntityIdSchema = z.string().min(1).max(130).regex(/^[a-z0-9_:-]+$/);

export function parseAuditQuery(params: URLSearchParams): Pick<ListQuery, "entityId" | "page" | "pageSize"> {
  const result = z
    .strictObject({
      entityId: auditEntityIdSchema.optional(),
      page: pageSchema.optional(),
      pageSize: pageSizeSchema.optional(),
    })
    .safeParse(searchObject(params));
  if (!result.success) {
    throw new MarketplaceError("invalid_request", "Audit filters take an entity ID, a page and a page size of 1 to 100.");
  }
  return result.data;
}

// ── Row ids ──────────────────────────────────────────────────────────────────

const flagIdSchema = z
  .string()
  .max(140)
  .refine((value) => {
    const separator = value.indexOf(":");
    if (separator < 0) return false;
    const campusId = value.slice(0, separator);
    const key = value.slice(separator + 1);
    return publicIdSchema.safeParse(campusId).success && (FLAG_KEYS as readonly string[]).includes(key);
  });

/** "<campusId>:<restaurantId>": a restaurant's service area on one campus. */
const serviceAreaIdSchema = z.string().refine((value) => {
  const [campusId, restaurantId, ...rest] = value.split(":");
  return rest.length === 0 && publicIdSchema.safeParse(campusId).success && publicIdSchema.safeParse(restaurantId).success;
});

const ID_SCHEMAS: Record<AdminEntity, z.ZodType<string>> = {
  campuses: publicIdSchema,
  hubs: publicIdSchema,
  restaurants: serviceAreaIdSchema,
  "fee-rules": uuidSchema,
  flags: flagIdSchema,
  capacity: uuidSchema,
  incidents: uuidSchema,
};

/** Malformed ids are rejected as invalid requests before reaching the database. */
export function parseEntityId(entity: AdminEntity, id: string): string {
  const result = ID_SCHEMAS[entity].safeParse(id);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      entity === "flags" ? "Flag IDs look like <campusId>:<flagKey>." : "That ID is not valid.",
    );
  }
  return result.data;
}

// ── Patches ──────────────────────────────────────────────────────────────────

const versioned = { version: versionSchema, requestId: uuidSchema };

const PATCH_SCHEMAS = {
  campuses: z.strictObject({
    ...versioned,
    name: name(120).optional(),
    city: name(120).optional(),
    status: z.enum(ENTITY_STATUSES.campuses).optional(),
  }),
  hubs: z.strictObject({
    ...versioned,
    name: name(120).optional(),
    status: z.enum(ENTITY_STATUSES.hubs).optional(),
    accessible: z.boolean().optional(),
    bagCapacity: z.number().int().min(1).max(1000).optional(),
  }),
  restaurants: z.strictObject({
    ...versioned,
    status: z.enum(ENTITY_STATUSES.restaurants).optional(),
    prepMinutes: z.number().int().min(1).max(180).optional(),
  }),
  "fee-rules": z.strictObject({
    ...versioned,
    name: name(80).optional(),
    status: z.enum(ENTITY_STATUSES["fee-rules"]).optional(),
    schedulePaise: feeScheduleSchema.optional(),
    effectiveFrom: effectiveFromSchema.optional(),
  }),
  flags: z.strictObject({
    ...versioned,
    status: z.enum(ENTITY_STATUSES.flags).optional(),
    rolloutPercent: z.number().int().min(0).max(100).optional(),
  }),
  capacity: z.strictObject({
    ...versioned,
    status: z.enum(ENTITY_STATUSES.capacity).optional(),
    prepCapacity: z.number().int().min(0).max(200).optional(),
    riderCapacity: z.number().int().min(0).max(200).optional(),
  }),
  incidents: z.strictObject({
    ...versioned,
    status: z.enum(ENTITY_STATUSES.incidents).optional(),
    severity: z.enum(SEVERITIES).optional(),
  }),
} satisfies Record<AdminEntity, z.ZodType>;

export type ParsedPatch<E extends AdminEntity> = {
  version: number;
  requestId: string;
  /** Only the editable fields that were sent. */
  patch: Omit<AdminPatch[E], "version" | "requestId">;
};

export function parseAdminPatch<E extends AdminEntity>(entity: E, body: unknown): ParsedPatch<E> {
  const result = PATCH_SCHEMAS[entity].safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "That change is not valid. Send only editable fields, within their limits, with the version and a request ID.",
    );
  }
  const { version, requestId, ...fields } = result.data as Record<string, unknown> & {
    version: number;
    requestId: string;
  };
  const patch = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  if (Object.keys(patch).length === 0) {
    throw new MarketplaceError("invalid_request", "Change at least one field.");
  }
  return { version, requestId, patch: patch as ParsedPatch<E>["patch"] };
}

// ── Creates ──────────────────────────────────────────────────────────────────

const feeRuleCreateSchema = z.strictObject({
  name: name(80),
  schedulePaise: feeScheduleSchema,
  effectiveFrom: effectiveFromSchema,
  campusId: publicIdSchema.optional(),
  requestId: uuidSchema,
});

export function parseFeeRuleCreate(body: unknown): FeeRuleCreate {
  const result = feeRuleCreateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Fee rules need a name of up to 80 characters, four amounts in paise (0–20000) that never increase, a start time and a request ID.",
    );
  }
  return result.data;
}

const incidentCreateSchema = z.strictObject({
  title: summary,
  hubId: publicIdSchema,
  severity: z.enum(SEVERITIES),
  requestId: uuidSchema,
});

export function parseIncidentCreate(body: unknown): IncidentCreate {
  const result = incidentCreateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Incidents need a title of 3 to 160 characters, a hub, a severity and a request ID.",
    );
  }
  return result.data;
}

// ── Ambassador ───────────────────────────────────────────────────────────────

export function parseTaskId(id: string): string {
  const result = publicIdSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("invalid_request", "That task ID is not valid.");
  return result.data;
}

const taskUpdateSchema = z.strictObject({ done: z.boolean(), ...versioned });

export function parseTaskUpdate(body: unknown): TaskUpdate {
  const result = taskUpdateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError("invalid_request", "Task updates need done, the version and a request ID.");
  }
  return result.data;
}

const feedbackCreateSchema = z.strictObject({
  hubId: publicIdSchema,
  category: z.enum(FEEDBACK_CATEGORIES),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  note: z.string().max(1000),
  requestId: uuidSchema,
});

export function parseFeedbackCreate(body: unknown): FeedbackCreate {
  const result = feedbackCreateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Feedback needs a hub, a category, a rating from 1 to 5, a note of up to 1000 characters and a request ID.",
    );
  }
  return result.data;
}

const escalationCreateSchema = z.strictObject({
  hubId: publicIdSchema,
  severity: z.enum(SEVERITIES),
  summary,
  requestId: uuidSchema,
});

export function parseEscalationCreate(body: unknown): EscalationCreate {
  const result = escalationCreateSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Escalations need a hub, a severity, a summary of 3 to 160 characters and a request ID.",
    );
  }
  return result.data;
}
