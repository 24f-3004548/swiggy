import { z } from "zod";
import { BUDGET_OPTIONS_PAISE, DIETARY_OPTIONS, type Preferences } from "@/lib/demo/preferences";
import { publicIdSchema } from "./cart";
import { MarketplaceError } from "./errors";

const dietaryIds = DIETARY_OPTIONS.map((option) => option.id) as [
  Preferences["dietary"] & string,
  ...(Preferences["dietary"] & string)[],
];

const preferencesSchema = z.strictObject({
  campusId: publicIdSchema,
  hubId: publicIdSchema,
  dietary: z.enum(dietaryIds).nullable(),
  budgetPaise: z
    .number()
    .int()
    .refine((value) => BUDGET_OPTIONS_PAISE.includes(value))
    .nullable(),
  language: z.enum(["en", "hi", "hinglish"]).nullable().optional(),
  theme: z.enum(["light", "dark", "system"]).nullable().optional(),
});

/** Parses untrusted Preferences. Campus and hub existence is checked by the database. */
export function parsePreferences(body: unknown): Preferences {
  const result = preferencesSchema.safeParse(body);
  if (!result.success) {
    throw new MarketplaceError(
      "invalid_request",
      "Choose a campus and hub, and use one of the listed dietary and budget options.",
    );
  }
  return result.data;
}
