/**
 * Sarvam adapter for Food Guide. Used only for language understanding:
 * Hindi and Hinglish interpretation into structured intent, and an optional
 * one-sentence reply in the user's register. It never sees prices and its
 * output never sets prices, availability or pools. Everything it returns is
 * validated and constrained to the catalog vocabulary.
 */
import { z } from "zod";
import type { CatalogVocabulary } from "@/lib/food-guide/intent";
import { ProviderError } from "@/lib/food-guide/provider";
import type { GuideIntent } from "@/lib/food-guide/types";
import { sarvamPost, type SarvamClientOptions, type SarvamConfig } from "./client";
import { chatCompletionSchema, intentJsonSchema, modelIntentSchema } from "./schemas";

export const SARVAM_CHAT_MODEL = "sarvam-105b";

function content(response: unknown): string {
  const parsed = chatCompletionSchema.safeParse(response);
  const text = parsed.success ? parsed.data.choices[0].message.content : null;
  if (!text) throw new ProviderError("invalid_response");
  return text;
}

/**
 * Extracts structured intent. Returns only fields the model set, filtered to
 * known categories and restaurants.
 */
export async function extractIntent(
  config: SarvamConfig,
  query: string,
  vocabulary: CatalogVocabulary,
  options: SarvamClientOptions = {},
): Promise<Partial<GuideIntent>> {
  const categories = [...vocabulary.categories];
  const restaurantIds = vocabulary.restaurants.map((restaurant) => restaurant.id);
  const response = await sarvamPost(
    config,
    "/v1/chat/completions",
    {
      model: SARVAM_CHAT_MODEL,
      temperature: 0,
      max_tokens: 300,
      reasoning_effort: null,
      response_format: {
        type: "json_schema",
        json_schema: { name: "food_guide_intent", schema: intentJsonSchema(categories, restaurantIds) },
      },
      messages: [
        {
          role: "system",
          content:
            "You convert a student's food request (English, Hindi or Hinglish) into JSON filters. " +
            "Only use the allowed categories and restaurant IDs. Use null or [] when the request does not say. " +
            "budgetRupees is the maximum total the student mentioned. Never invent anything else. " +
            `Restaurants: ${vocabulary.restaurants.map((r) => `${r.id} = ${r.name}`).join("; ")}.`,
        },
        { role: "user", content: query },
      ],
    },
    options,
  );

  let json: unknown;
  try {
    json = JSON.parse(content(response));
  } catch (error) {
    throw error instanceof ProviderError ? error : new ProviderError("invalid_response");
  }
  const parsed = modelIntentSchema.safeParse(json);
  if (!parsed.success) throw new ProviderError("invalid_response");

  const model = parsed.data;
  const known = new Set(categories);
  const knownRestaurants = new Set(restaurantIds);
  const set: Partial<GuideIntent> = {};
  if (model.budgetRupees != null) set.budgetPaise = model.budgetRupees * 100;
  if (model.dietary != null) set.dietary = model.dietary;
  const cats = (model.categories ?? []).filter((category) => known.has(category));
  if (cats.length > 0) set.categories = cats;
  const restaurants = (model.restaurantIds ?? []).filter((id) => knownRestaurants.has(id));
  if (restaurants.length > 0) set.restaurantIds = restaurants;
  const terms = (model.terms ?? []).map((term) => term.toLowerCase()).filter((term) => /^[a-z ]{2,24}$/.test(term));
  if (terms.length > 0) set.terms = terms;
  if (model.spicy != null) set.spicy = model.spicy;
  if (model.highProtein) set.highProtein = true;
  if (model.filling) set.filling = true;
  if (model.zeroDelivery) set.zeroDelivery = true;
  if (model.poolOnly || model.zeroDelivery) set.poolOnly = true;
  if (model.groupSize != null) set.groupSize = model.groupSize;
  if (model.sort != null) set.sort = model.sort;
  return set;
}

const replySchema = z
  .string()
  .trim()
  .min(8)
  .max(220)
  // No numbers or currency: amounts always come from code.
  .refine((text) => !/[0-9०-९₹]/.test(text) && !/\b(rs|inr|rupees?)\b/i.test(text));

/**
 * Rephrases a code-written summary in the student's register (for example
 * Hinglish). Returns null when the reply is unusable; the caller keeps its own.
 */
export async function composeReply(
  config: SarvamConfig,
  query: string,
  facts: string,
  options: SarvamClientOptions = {},
): Promise<string | null> {
  const response = await sarvamPost(
    config,
    "/v1/chat/completions",
    {
      model: SARVAM_CHAT_MODEL,
      temperature: 0.2,
      max_tokens: 120,
      reasoning_effort: null,
      messages: [
        {
          role: "system",
          content:
            "Write one short, friendly sentence for a student in the same language style as their message. " +
            "Use only the facts given. Do not include any numbers, prices or currency.",
        },
        { role: "user", content: `Student said: ${query}\nFacts: ${facts}` },
      ],
    },
    options,
  );
  const parsed = replySchema.safeParse(content(response));
  return parsed.success ? parsed.data : null;
}
