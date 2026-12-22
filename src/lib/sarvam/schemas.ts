import { z } from "zod";

/** The part of an OpenAI-compatible chat completion response we read. */
export const chatCompletionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable() }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
});

/**
 * Model-extracted intent, one schema per field. Each field is validated on its
 * own so one bad value drops that field rather than the whole answer. Money is
 * whole rupees here and converted to paise in code.
 *
 * The model is deliberately not asked for categories, restaurants, meal
 * attributes or pool preference: live testing showed it invents them (it read
 * "roommate ke saath" as a pool request). Food words come back as
 * `terms` and are mapped through the rules vocabulary in code.
 */
export const modelIntentFields = {
  budgetRupees: z.number().int().min(20).max(5000),
  dietary: z.enum(["vegetarian", "eggetarian", "vegan", "jain"]),
  spicy: z.boolean(),
  groupSize: z.number().int().min(2).max(8),
  sort: z.enum(["best", "cheapest"]),
  terms: z.array(z.string()).max(8),
} as const;

export type ModelIntent = { [K in keyof typeof modelIntentFields]?: z.infer<(typeof modelIntentFields)[K]> };

/** Pulls the first JSON object out of model text, tolerating code fences and prose. */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Keeps each field that validates and drops the rest. */
export function readModelIntent(json: Record<string, unknown>): ModelIntent {
  const intent: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(modelIntentFields)) {
    const parsed = schema.safeParse(json[key]);
    if (parsed.success) intent[key] = parsed.data;
  }
  return intent as ModelIntent;
}
