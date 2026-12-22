/**
 * Sarvam adapter for Food Guide. Used only for language understanding:
 * Hindi and Hinglish interpretation into structured intent, and an optional
 * one-sentence reply in the user's register. It never sees prices and its
 * output never sets prices, availability or pools. Everything it returns is
 * validated and constrained to the catalog vocabulary.
 */
import { z } from "zod";
import { parseQuery, type CatalogVocabulary } from "@/lib/food-guide/intent";
import { ProviderError } from "@/lib/food-guide/provider";
import type { GuideIntent } from "@/lib/food-guide/types";
import { sarvamPost, type SarvamClientOptions, type SarvamConfig } from "./client";
import { chatCompletionSchema, extractJsonObject, readModelIntent } from "./schemas";

export const SARVAM_CHAT_MODEL = "sarvam-105b";

/** How many times a truncated or unparseable intent answer is asked for. */
const INTENT_ATTEMPTS = 2;

const INTENT_PROMPT =
  "Convert a student's food request (English, Hindi or Hinglish) into JSON. Keys: " +
  "budgetRupees (integer maximum total the student mentioned, or null), " +
  "dietary (vegetarian|eggetarian|vegan|jain|null), spicy (true|false|null), " +
  "groupSize (people eating together including the student, or null), " +
  "sort (cheapest if they ask for cheap or sasta food, else null), " +
  "terms (dish or ingredient words the student wrote, in English, or []). " +
  "Use null when the request does not say. Never guess. Reply with one line of minified JSON only.";

function choice(response: unknown): { text: string; truncated: boolean } {
  const parsed = chatCompletionSchema.safeParse(response);
  const first = parsed.success ? parsed.data.choices[0] : null;
  if (!first?.message.content) throw new ProviderError("invalid_response");
  return { text: first.message.content, truncated: first.finish_reason === "length" };
}

/**
 * Extracts structured intent. Returns only fields the model set. Food words
 * are mapped through the rules vocabulary, so categories, restaurants and
 * attributes always come from code tables, never from model text.
 */
export async function extractIntent(
  config: SarvamConfig,
  query: string,
  vocabulary: CatalogVocabulary,
  options: SarvamClientOptions = {},
): Promise<Partial<GuideIntent>> {
  let json: Record<string, unknown> | null = null;
  for (let attempt = 1; attempt <= INTENT_ATTEMPTS && !json; attempt++) {
    const response = await sarvamPost(
      config,
      "/v1/chat/completions",
      {
        model: SARVAM_CHAT_MODEL,
        temperature: 0,
        max_tokens: 160,
        reasoning_effort: null,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: INTENT_PROMPT },
          { role: "user", content: query },
        ],
      },
      options,
    );
    const { text, truncated } = choice(response);
    json = truncated ? null : extractJsonObject(text);
  }
  if (!json) throw new ProviderError("invalid_response");

  const model = readModelIntent(json);
  const set: Partial<GuideIntent> = {};
  if (model.budgetRupees !== undefined) set.budgetPaise = model.budgetRupees * 100;
  if (model.dietary !== undefined) set.dietary = model.dietary;
  if (model.spicy !== undefined) set.spicy = model.spicy;
  if (model.groupSize !== undefined) set.groupSize = model.groupSize;
  if (model.sort === "cheapest") set.sort = "cheapest";

  // Words like "meetha" or "momos" become categories and terms only when the
  // code vocabulary recognises them. Filler words and invented values drop out.
  const words = (model.terms ?? []).filter((term) => term.length <= 40).join(" ");
  if (words) {
    const mapped = parseQuery(words, vocabulary).set;
    if (mapped.categories) set.categories = mapped.categories;
    if (mapped.terms) set.terms = mapped.terms;
    if (mapped.restaurantIds) set.restaurantIds = mapped.restaurantIds;
    if (mapped.filling) set.filling = true;
    if (mapped.highProtein) set.highProtein = true;
  }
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
  const parsed = replySchema.safeParse(choice(response).text);
  return parsed.success ? parsed.data : null;
}
