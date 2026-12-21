import { z } from "zod";

/** The part of an OpenAI-compatible chat completion response we read. */
export const chatCompletionSchema = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable() }) }))
    .min(1),
});

/**
 * Model-extracted intent. Every field is optional and nullable; values are
 * checked against the catalog vocabulary before use. Money is whole rupees
 * here and converted to paise in code.
 */
export const modelIntentSchema = z.object({
  budgetRupees: z.number().int().min(20).max(5000).nullable().optional(),
  dietary: z.enum(["vegetarian", "eggetarian", "vegan", "jain"]).nullable().optional(),
  categories: z.array(z.string().max(40)).max(6).nullable().optional(),
  restaurantIds: z.array(z.string().max(64)).max(4).nullable().optional(),
  terms: z.array(z.string().min(2).max(24)).max(5).nullable().optional(),
  spicy: z.boolean().nullable().optional(),
  highProtein: z.boolean().nullable().optional(),
  filling: z.boolean().nullable().optional(),
  poolOnly: z.boolean().nullable().optional(),
  zeroDelivery: z.boolean().nullable().optional(),
  groupSize: z.number().int().min(2).max(8).nullable().optional(),
  sort: z.enum(["best", "cheapest"]).nullable().optional(),
});

export type ModelIntent = z.infer<typeof modelIntentSchema>;

/** JSON Schema sent as response_format so the model answers in this shape. */
export function intentJsonSchema(categories: readonly string[], restaurantIds: readonly string[]) {
  const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      budgetRupees: nullable({ type: "integer", minimum: 20, maximum: 5000 }),
      dietary: nullable({ type: "string", enum: ["vegetarian", "eggetarian", "vegan", "jain"] }),
      categories: { type: "array", items: { type: "string", enum: categories }, maxItems: 6 },
      restaurantIds: { type: "array", items: { type: "string", enum: restaurantIds }, maxItems: 4 },
      terms: { type: "array", items: { type: "string" }, maxItems: 5 },
      spicy: nullable({ type: "boolean" }),
      highProtein: nullable({ type: "boolean" }),
      filling: nullable({ type: "boolean" }),
      poolOnly: nullable({ type: "boolean" }),
      zeroDelivery: nullable({ type: "boolean" }),
      groupSize: nullable({ type: "integer", minimum: 2, maximum: 8 }),
      sort: nullable({ type: "string", enum: ["best", "cheapest"] }),
    },
    required: [
      "budgetRupees", "dietary", "categories", "restaurantIds", "terms", "spicy",
      "highProtein", "filling", "poolOnly", "zeroDelivery", "groupSize", "sort",
    ],
  };
}
