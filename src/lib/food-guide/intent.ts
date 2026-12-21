/**
 * Deterministic intent extraction for English, Hindi (Devanagari) and
 * Hinglish. Works without any provider. The parser returns only the fields a
 * query explicitly set, so follow-ups ("make it vegetarian", "show cheaper
 * options") merge into the previous intent instead of replacing it.
 *
 * The vocabulary is data, not per-sentence rules: extend the tables below to
 * teach it new words.
 */
import type { DietaryPreference } from "@/lib/demo/preferences";
import type { GuideIntent } from "./types";

export type CatalogVocabulary = {
  categories: readonly string[];
  restaurants: readonly { id: string; name: string }[];
  hubs: readonly { id: string; name: string }[];
};

export type ParsedQuery = {
  /** Fields the query set explicitly. */
  set: Partial<GuideIntent>;
  /** True when the query asked to start over. */
  reset: boolean;
  /** True when nothing in the query was understood. */
  empty: boolean;
};

export const DEFAULT_INTENT: GuideIntent = {
  budgetPaise: null,
  dietary: null,
  categories: [],
  restaurantIds: [],
  terms: [],
  spicy: null,
  highProtein: false,
  filling: false,
  poolOnly: false,
  zeroDelivery: false,
  groupSize: null,
  hubId: null,
  sort: "best",
};

/** Devanagari words mapped to the romanized tokens the rules below understand. */
const DEVANAGARI: [string, string][] = [
  ["शाकाहारी", "veg"],
  ["वेज", "veg"],
  ["नॉन वेज", "nonveg"],
  ["मांसाहारी", "nonveg"],
  ["जैन", "jain"],
  ["तीखा", "teekha"],
  ["तीखी", "teekha"],
  ["मसालेदार", "masaledar"],
  ["मिर्च", "mirchi"],
  ["कम", "kam"],
  ["सस्ता", "sasta"],
  ["सस्ते", "sasta"],
  ["सस्ती", "sasta"],
  ["रुपये", "rs"],
  ["रुपए", "rs"],
  ["रु", "rs"],
  ["के अंदर", "ke andar"],
  ["के नीचे", "ke niche"],
  ["से कम", "se kam"],
  ["तक", "tak"],
  ["सौ", "sau"],
  ["डेढ़", "dedh"],
  ["ढाई", "dhai"],
  ["दो", "do"],
  ["तीन", "teen"],
  ["भरपेट", "bharpet"],
  ["पेट भर", "pet bhar"],
  ["भूख", "bhookh"],
  ["प्रोटीन", "protein"],
  ["बिरयानी", "biryani"],
  ["मोमोज", "momos"],
  ["मोमो", "momos"],
  ["डोसा", "dosa"],
  ["इडली", "idli"],
  ["थाली", "thali"],
  ["रोल", "roll"],
  ["चाय", "chai"],
  ["कॉफी", "coffee"],
  ["लस्सी", "lassi"],
  ["मीठा", "meetha"],
  ["मिठाई", "mithai"],
  ["समोसा", "samosa"],
  ["पनीर", "paneer"],
  ["चिकन", "chicken"],
  ["अंडा", "anda"],
  ["अंडे", "anda"],
  ["पूल", "pool"],
  ["दोस्त", "dost"],
  ["रूममेट", "roommate"],
  ["मुफ्त", "free"],
  ["फ्री", "free"],
  ["डिलीवरी", "delivery"],
  ["कुछ", "kuch"],
  ["बताओ", "batao"],
  ["बता", "bata"],
];

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

export function normalizeQuery(raw: string): string {
  let text = raw.normalize("NFKC").toLowerCase();
  text = text.replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)));
  for (const [hindi, roman] of DEVANAGARI) text = text.split(hindi).join(` ${roman} `);
  text = text.replace(/₹/g, " rs ").replace(/(\d),(\d{3})/g, "$1$2");
  text = text.replace(/\b(\d+)\s*\/-/g, "$1 rs ");
  text = text.replace(/-/g, " ");
  text = text.replace(/[^\p{L}\p{N}\s.]/gu, " ").replace(/(?<!\d)\.|\.(?!\d)/g, " ");
  return ` ${text.replace(/\s+/g, " ").trim()} `;
}

const has = (text: string, pattern: RegExp) => pattern.test(text);
const words = (list: string) => new RegExp(`\\s(?:${list})(?=\\s)`);

// Number words used for budgets: "dedh sau" = 150, "do sau" = 200.
const HUNDREDS: Record<string, number> = {
  ek: 100, do: 200, teen: 300, char: 400, chaar: 400, paanch: 500, panch: 500,
  dedh: 150, dhai: 250, sadhe: 0,
};

const BUDGET_CUE = "under|below|less than|within|upto|up to|max|maximum|budget|andar|ke andar|ke under|se kam|tak|ke niche|niche|neeche|limit|only|bas";
const CURRENCY = "rs|inr|rupees|rupee|rupaye|rupay|rupiya|bucks";

function parseBudget(text: string): number | null {
  const amounts: number[] = [];
  const cueBefore = new RegExp(`\\s(?:${BUDGET_CUE})\\s+(?:(?:${CURRENCY})\\s*)?(\\d{2,5})(?:\\s|$)`, "g");
  const cueAfter = new RegExp(`\\s(\\d{2,5})\\s*(?:(?:${CURRENCY})\\s+)?(?:${BUDGET_CUE})(?=\\s)`, "g");
  const currency = new RegExp(`\\s(?:(?:${CURRENCY})\\s*(\\d{2,5})|(\\d{2,5})\\s*(?:${CURRENCY}))(?=\\s)`, "g");
  for (const pattern of [cueBefore, cueAfter, currency]) {
    for (const match of text.matchAll(pattern)) amounts.push(Number(match[1] ?? match[2]));
  }
  const spoken = text.match(/\s(ek|do|teen|chaar|char|paanch|panch|dedh|dhai)\s+sau(?=\s)/);
  if (spoken) amounts.push(HUNDREDS[spoken[1]]);
  else if (has(text, /\ssau\s+(?:rs\s+)?(?:ke andar|tak|se kam|ke niche)/)) amounts.push(100);
  const valid = amounts.filter((rupees) => rupees >= 20 && rupees <= 5000);
  return valid.length > 0 ? Math.min(...valid) * 100 : null;
}

function parseDietary(text: string): DietaryPreference | null | undefined {
  if (has(text, words("non veg|non-veg|nonveg|non vegetarian|non-vegetarian"))) return null;
  if (has(text, words("jain"))) return "jain";
  if (has(text, words("vegan|plant based|plant-based|dairy free|dairy-free"))) return "vegan";
  if (has(text, words("eggetarian|egg veg|veg with egg"))) return "eggetarian";
  if (has(text, words("veg|vegetarian|veggie|shakahari|pure veg|no meat|without meat|meatless|sattvic"))) return "vegetarian";
  return undefined;
}

function parseSpicy(text: string): boolean | undefined {
  const spice = "spicy|spice|teekha|tikha|teekhi|tikhi|teekhe|mirchi|masaledar|chatpata|chatpati|hot";
  if (has(text, new RegExp(`\\s(?:not|no|less|kam|bina|without|non|zero)\\s+(?:${spice})(?=\\s)`)) ||
      has(text, words("mild|bland|halka|light on spice"))) {
    return false;
  }
  if (has(text, words(spice))) return true;
  return undefined;
}

/** Keyword → catalog category. Only categories present in the catalog are kept. */
const CATEGORY_WORDS: [string, string][] = [
  ["biryani|biriyani|briyani|dum", "Biryani"],
  ["momo|momos|dumpling|dumplings", "Momos"],
  ["roll|rolls|kathi|wrap|wraps|frankie", "Rolls"],
  ["dosa|idli|south indian|podi|uttapam", "South Indian"],
  ["thali", "Thali"],
  ["noodles|chinese|hakka|chowmein", "Chinese"],
  ["chai|tea|coffee|lassi|drink|drinks|beverage|beverages|peene|shake", "Beverages"],
  ["dessert|desserts|sweet|sweets|meetha|mithai|brownie|ladoo|laddoo|jamun", "Desserts"],
  ["snack|snacks|nashta|samosa|vada pav|vadapav|chaat", "Snacks"],
  ["salad|salads", "Salads"],
  ["healthy|light meal|diet", "Healthy"],
  ["rajma|chole|khichdi|dal|north indian|punjabi|ghar ka khana|home food", "North Indian"],
  ["rice bowl|bowl", "Rice bowls"],
];

/** Dish words matched against names and descriptions. */
const TERM_WORDS: [string, string][] = [
  ["paneer", "paneer"],
  ["chicken|murgh", "chicken"],
  ["egg|eggs|anda|ande|omelette", "egg"],
  ["mutton|lamb|gosht", "mutton"],
  ["chana|chickpea|chickpeas", "chana"],
  ["coconut|nariyal", "coconut"],
  ["chocolate", "chocolate"],
  ["potato|aloo", "potato"],
];

const FILLING = "filling|bharpet|pet bhar|pet bhare|pet bharne|heavy|full meal|proper meal|hearty|bhookh|bhook|bhukh|bhuk|hungry|starving";
const PROTEIN = "protein|high protein|high-protein|gym|gains|muscle";
const CHEAPER = "cheaper|cheapest|cheap|sasta|saste|sasti|kam daam|kam paise|lowest price|low price|budget friendly|budget-friendly|affordable|economical";
const POOL = "pool|pools|pooled|pooling|share delivery|split delivery|shared delivery|delivery share";
const ZERO_DELIVERY = "free delivery|zero delivery|0 delivery|no delivery fee|delivery free|delivery fee zero|free mein delivery|delivery muft|rs 0 delivery";
const RESET = "start over|new search|reset|forget that|clear filters|clear all|sab hatao";

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ek: 1, do: 2, teen: 3, char: 4, chaar: 4 };

function parseGroup(text: string): number | undefined {
  const friends = text.match(/\swith\s+(\d|one|two|three|four|five|six|seven)\s+(?:friends|mates|people|others)(?=\s)/);
  if (friends) return Math.min(8, (NUMBER_WORDS[friends[1]] ?? Number(friends[1])) + 1);
  const people = text.match(/\s(\d|two|three|four|five|six|seven|do|teen|char|chaar)\s+(?:people|log|logon|students|of us|jan)(?=\s)/);
  if (people) return Math.min(8, NUMBER_WORDS[people[1]] ?? Number(people[1]));
  if (has(text, words("roommate|room mate|roomie|roommates|partner|buddy|bestie|friend|dost"))) return 2;
  return undefined;
}

function matchList<T extends { id: string; name: string }>(text: string, list: readonly T[]): string[] {
  return list
    .filter((entry) => {
      const name = normalizeQuery(entry.name).trim().replace(/\s+/g, " ");
      const id = entry.id.replace(/-/g, " ");
      return text.includes(` ${name} `) || text.includes(` ${id} `);
    })
    .map((entry) => entry.id);
}

export function parseQuery(raw: string, vocabulary: CatalogVocabulary): ParsedQuery {
  const text = normalizeQuery(raw);
  const set: Partial<GuideIntent> = {};

  const reset = has(text, words(RESET));
  const budget = parseBudget(text);
  if (budget !== null) set.budgetPaise = budget;

  const dietary = parseDietary(text);
  if (dietary !== undefined) set.dietary = dietary;

  const spicy = parseSpicy(text);
  if (spicy !== undefined) set.spicy = spicy;

  const available = new Set(vocabulary.categories);
  const categories = CATEGORY_WORDS.filter(([pattern, category]) => available.has(category) && has(text, words(pattern)))
    .map(([, category]) => category);
  if (categories.length > 0) set.categories = [...new Set(categories)];

  const terms = TERM_WORDS.filter(([pattern]) => has(text, words(pattern))).map(([, term]) => term);
  if (terms.length > 0) set.terms = terms;

  const restaurants = matchList(text, vocabulary.restaurants);
  if (restaurants.length > 0) set.restaurantIds = restaurants;

  const hubs = matchList(text, vocabulary.hubs);
  if (hubs.length > 0) set.hubId = hubs[0];

  if (has(text, words(FILLING))) set.filling = true;
  if (has(text, words(PROTEIN))) set.highProtein = true;
  if (has(text, words(CHEAPER))) set.sort = "cheapest";

  if (has(text, words(ZERO_DELIVERY))) {
    set.zeroDelivery = true;
    set.poolOnly = true;
  } else if (has(text, words(POOL))) {
    set.poolOnly = true;
  }

  const group = parseGroup(text);
  if (group !== undefined) set.groupSize = group;

  return { set, reset, empty: Object.keys(set).length === 0 && !reset };
}

/**
 * Merges a parsed query into the previous intent. Scalars and lists the query
 * mentions replace the previous value; everything else carries over.
 */
export function mergeIntent(previous: GuideIntent | null, parsed: ParsedQuery): GuideIntent {
  const base = parsed.reset || !previous ? DEFAULT_INTENT : previous;
  const merged: GuideIntent = { ...base, ...parsed.set };
  if (merged.zeroDelivery) merged.poolOnly = true;
  return merged;
}
