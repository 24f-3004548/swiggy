import { z } from "zod";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import { campusDateSchema, versionSchema } from "@/lib/scheduling/schemas";
import {
  REMINDER_OPTIONS_MINUTES,
  ROUTINE_LIMITS,
  type RoutineCreate,
  type RoutineSkip,
  type RoutineUpdate,
} from "./types";

const PRESETS = ["morning_chai", "lunch_break", "post_gym", "evening_snacks", "dinner", "midnight_hunger", "custom"] as const;

const nameSchema = z.string().trim().min(1).max(ROUTINE_LIMITS.nameMax);
const weekdaysSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1)
  .max(7)
  .refine((days) => new Set(days).size === days.length);
const timeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const remindersSchema = z.strictObject({
  enabled: z.boolean(),
  minutesBefore: z
    .number()
    .int()
    .refine((value) => REMINDER_OPTIONS_MINUTES.includes(value)),
});

const PATCH_KEYS = ["name", "weekdays", "time", "restaurantId", "hubId", "status", "reminders"] as const;

const schemas = {
  create: z.strictObject({
    name: nameSchema,
    preset: z.enum(PRESETS),
    weekdays: weekdaysSchema,
    time: timeSchema,
    restaurantId: publicIdSchema,
    hubId: publicIdSchema,
    reminders: remindersSchema.optional(),
    requestId: uuidSchema,
  }),
  update: z
    .strictObject({
      name: nameSchema.optional(),
      weekdays: weekdaysSchema.optional(),
      time: timeSchema.optional(),
      restaurantId: publicIdSchema.optional(),
      hubId: publicIdSchema.optional(),
      status: z.enum(["active", "paused"]).optional(),
      reminders: remindersSchema.optional(),
      version: versionSchema,
      requestId: uuidSchema,
    })
    .refine((body) => PATCH_KEYS.some((key) => body[key] !== undefined)),
  skip: z.strictObject({
    date: campusDateSchema,
    skip: z.boolean().optional(),
    version: versionSchema,
    requestId: uuidSchema,
  }),
};

function parse<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new MarketplaceError("invalid_request", message);
  return result.data;
}

export const parseRoutineCreate = (body: unknown): RoutineCreate =>
  parse(
    schemas.create,
    body,
    `Routines need a name of up to ${ROUTINE_LIMITS.nameMax} characters, a preset, one or more different weekdays, a time as HH:mm, a restaurant, a hub and a request ID. Reminders can be 10, 15, 30 or 60 minutes before.`,
  );
export const parseRoutineUpdate = (body: unknown): RoutineUpdate =>
  parse(
    schemas.update,
    body,
    "Change at least one routine field and send the routine version and a request ID.",
  );
export const parseRoutineSkip = (body: unknown): RoutineSkip =>
  parse(schemas.skip, body, "Send a date as YYYY-MM-DD with the routine version and a request ID.");

/** Only the fields being changed, using contract key names. */
export function routinePatch(update: RoutineUpdate): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of PATCH_KEYS) {
    if (update[key] !== undefined) patch[key] = update[key];
  }
  return patch;
}

export function parseRoutineId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_routine", "That routine does not exist.");
  return result.data;
}

export function parseNotificationId(id: string): string {
  const result = uuidSchema.safeParse(id);
  if (!result.success) throw new MarketplaceError("unknown_notification", "That notification does not exist.");
  return result.data;
}
