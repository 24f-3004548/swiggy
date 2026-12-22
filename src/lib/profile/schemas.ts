import { z } from "zod";
import { BUDGET_OPTIONS_PAISE, DIETARY_OPTIONS } from "@/lib/demo/preferences";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { uuidSchema } from "@/lib/pools/schemas";
import { AVATAR_COUNT, DISPLAY_NAME_MAX, LANGUAGES, THEMES, type ProfilePatch } from "./types";

const dietaryIds = DIETARY_OPTIONS.map((option) => option.id) as [string, ...string[]];
const RESERVED = /(^|[^\p{L}])(admin|administrator|moderator|staff|vendor|official|support|swiggy|tiss|quad)([^\p{L}]|$)/iu;

/** Letters, spaces, dots, apostrophes and hyphens; no role-like or organisation names. */
export const displayNameSchema = z
  .string()
  .trim()
  .max(DISPLAY_NAME_MAX)
  .refine((name) => name === "" || (/^\p{L}[\p{L}\p{M} .'-]*$/u.test(name) && !RESERVED.test(name)));

export const languageSchema = z.enum(LANGUAGES as [string, ...string[]]);
export const themeSchema = z.enum(THEMES as [string, ...string[]]);

const patchSchema = z
  .strictObject({
    displayName: displayNameSchema.nullable().optional(),
    avatarId: z.string().regex(new RegExp(`^avatar-([0-9]|1[01])$`)).nullable().optional(),
    campusId: publicIdSchema.optional(),
    hubId: publicIdSchema.optional(),
    dietary: z.enum(dietaryIds).nullable().optional(),
    budgetPaise: z.number().int().refine((value) => BUDGET_OPTIONS_PAISE.includes(value)).nullable().optional(),
    language: languageSchema.optional(),
    theme: themeSchema.optional(),
    notifications: z
      .strictObject({
        reservationUpdates: z.boolean().optional(),
        orderUpdates: z.boolean().optional(),
        routineReminders: z.boolean().optional(),
      })
      .optional(),
    version: z.number().int().min(0).max(2_147_483_647),
    requestId: uuidSchema,
  })
  .refine((body) => Object.keys(body).some((key) => key !== "version" && key !== "requestId"));

export function parseProfilePatch(body: unknown): ProfilePatch {
  const result = patchSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      `Check your profile: names use letters only (up to ${DISPLAY_NAME_MAX}), avatars are 0–${AVATAR_COUNT - 1}, and only listed options are allowed.`,
    );
  }
  return result.data as ProfilePatch;
}
