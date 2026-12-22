import { z } from "zod";
import { findHub, type DietaryTag } from "./fixture";

/** Demo-only local persistence. Replaced by account-scoped storage in round 2. */
export const PREFERENCES_STORAGE_KEY = "quad:preferences";

export type DietaryPreference = Exclude<DietaryTag, "non-vegetarian">;

export const DIETARY_OPTIONS: readonly { id: DietaryPreference; label: string }[] = [
  { id: "vegetarian", label: "Vegetarian" },
  { id: "eggetarian", label: "Eggetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "jain", label: "Jain" },
];

export const BUDGET_OPTIONS_PAISE: readonly number[] = [10000, 15000, 20000, 30000];

export type Preferences = {
  campusId: string;
  hubId: string;
  dietary: DietaryPreference | null;
  budgetPaise: number | null;
  /** Optional so older saved preferences still parse. Absent means unchanged on save. */
  language?: "en" | "hi" | "hinglish" | null;
  theme?: "light" | "dark" | "system" | null;
};

const storedShape = z.object({
  version: z.literal(1),
  campusId: z.string(),
  hubId: z.string(),
  dietary: z.unknown().optional(),
  budgetPaise: z.unknown().optional(),
});

export type ParsedPreferences =
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "ready"; preferences: Preferences };

/**
 * Reads the stored value defensively. Campus and hub must resolve against the
 * fixture or the whole record is invalid. Unrecognised optional fields are
 * dropped so a stale dietary or budget value never blocks the home screen.
 */
export function parseStoredPreferences(raw: string | null): ParsedPreferences {
  if (raw === null) return { status: "empty" };

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { status: "invalid" };
  }

  const result = storedShape.safeParse(json);
  if (!result.success) return { status: "invalid" };

  const { campusId, hubId, dietary, budgetPaise } = result.data;
  if (!findHub(campusId, hubId)) return { status: "invalid" };

  return {
    status: "ready",
    preferences: {
      campusId,
      hubId,
      dietary: DIETARY_OPTIONS.find((option) => option.id === dietary)?.id ?? null,
      budgetPaise:
        typeof budgetPaise === "number" && BUDGET_OPTIONS_PAISE.includes(budgetPaise)
          ? budgetPaise
          : null,
    },
  };
}

export function serializePreferences(preferences: Preferences): string {
  return JSON.stringify({ version: 1, ...preferences });
}

/** Whether a menu item's dietary tag satisfies the student's stated preference. */
export function satisfiesDietary(tag: DietaryTag, preference: DietaryPreference): boolean {
  switch (preference) {
    case "vegan":
      return tag === "vegan";
    case "jain":
      return tag === "jain";
    case "vegetarian":
      return tag === "vegetarian" || tag === "vegan" || tag === "jain";
    case "eggetarian":
      return tag !== "non-vegetarian";
  }
}
