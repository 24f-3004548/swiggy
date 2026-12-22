/**
 * Deterministic intent extraction for English, Hindi (Devanagari) and
 * Hinglish. Works without any provider. The parser returns only the fields a
 * query explicitly set, so follow-ups ("make it vegetarian", "show cheaper
 * options") merge into the previous intent instead of replacing it.
 *
 * The vocabulary is data, not per-sentence rules: extend the tables below to
 * teach it new words.
 */
import { DEMO_CAMPUSES } from "@/lib/demo/fixture";
import type { DietaryPreference } from "@/lib/demo/preferences";
import type { GuideIntent, GuideMealTime } from "./types";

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
  campusId: null,
  mentionedHubIds: [],
  mealTime: null,
  wantsSchedule: false,
  desiredTime: null,
};

/** Devanagari words mapped to the romanized tokens the rules below understand. */
const DEVANAGARI: [string, string][] = [
  // Campus, hub and meal-time phrases first, so shorter words below do not split them.
  ["मेनू", "menu"],
  ["मेन गेट", "main gate"],
  ["मेन", "main"],
  ["गेट", "gate"],
  ["हॉस्टल", "hostel"],
  ["होस्टल", "hostel"],
  ["हॉस्टेल", "hostel"],
  ["कैंपस", "campus"],
  ["कैम्पस", "campus"],
  ["नया", "naya"],
  ["नए", "naye"],
  ["पुराना", "purana"],
  ["एम्फीथिएटर", "amphitheatre"],
  ["क्वाड्रैंगल", "quadrangle"],
  ["के लिए", "ke liye"],
  ["के पास", "ke paas"],
  ["रात का खाना", "raat ka khana"],
  ["रात को", "raat ko"],
  ["खाना", "khana"],
  ["नाश्ता", "nashta"],
  ["सुबह", "subah"],
  ["दोपहर", "dopahar"],
  ["लंच", "lunch"],
  ["डिनर", "dinner"],
  ["बाद में", "baad mein"],
  ["से पहले", "se pehle"],
  ["पहले से", "pehle se"],
  ["लेक्चर", "lecture"],
  ["क्लास", "class"],
  // Clock times: "डेढ़ बजे", "साढ़े १२ बजे".
  ["बजे", "baje"],
  ["साढ़े", "saade"],
  ["पौने", "paune"],
  ["सवा", "sawa"],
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
  for (const [hindi, roman] of DEVANAGARI) text = text.split(hindi.normalize("NFKC")).join(` ${roman} `);
  text = text.replace(/₹/g, " rs ").replace(/@/g, " at ").replace(/(\d),(\d{3})/g, "$1$2");
  text = text.replace(/\b(\d+)\s*\/-/g, "$1 rs ");
  text = text.replace(/-/g, " ");
  // Colons survive only inside clock times ("12:30").
  text = text.replace(/[^\p{L}\p{N}\s.:]/gu, " ").replace(/(?<!\d)\.|\.(?!\d)/g, " ").replace(/(?<!\d):|:(?!\d)/g, " ");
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


// ---------------------------------------------------------------------------
// Campuses and hubs. Built from DEMO_CAMPUSES so ids never drift from the
// fixture. Aliases are keyed by the campus short name and hub name.
// ---------------------------------------------------------------------------

export type CampusHubInfo = { id: string; name: string; campusId: string; campusShortName: string | null };

/** Every known hub with its campus. */
export const CAMPUS_HUBS: readonly CampusHubInfo[] = DEMO_CAMPUSES.flatMap((campus) =>
  campus.hubs.map((hub) => ({ id: hub.id, name: hub.name, campusId: campus.id, campusShortName: campus.shortName ?? null })),
);

const HUB_BY_ID = new Map(CAMPUS_HUBS.map((hub) => [hub.id, hub]));

/** Campus of a hub, or null when the hub is not in the campus fixture. */
export function campusOfHub(hubId: string): string | null {
  return HUB_BY_ID.get(hubId)?.campusId ?? null;
}

/** "Main Campus · Main Gate" for campuses with a short name, otherwise the hub name. */
export function hubLabel(hubId: string, fallbackName?: string): string {
  const hub = HUB_BY_ID.get(hubId);
  if (!hub) return fallbackName ?? hubId;
  return hub.campusShortName ? `${hub.campusShortName} · ${hub.name}` : (fallbackName ?? hub.name);
}

/** The campus short name ("New Campus"), or its full name. */
export function campusLabel(campusId: string): string {
  const campus = DEMO_CAMPUSES.find((entry) => entry.id === campusId);
  return campus ? (campus.shortName ?? campus.name) : campusId;
}

/** Spoken names for campuses, keyed by short name. "TISS" alone names the institution, not a campus. */
const CAMPUS_ALIASES: Record<string, string[]> = {
  "Main Campus": ["main campus", "old campus", "purana campus", "purane campus", "puraana campus"],
  "New Campus": [
    "new campus", "naya campus", "naye campus", "nayi campus", "naoroji campus", "naoroji", "campus annexe",
    "annexe", "annex",
  ],
};

/** Spoken names for hubs, keyed by hub name. Each entry is a regex fragment matched as whole words. */
const HUB_ALIASES: Record<string, string[]> = {
  "Back Gate": [
    "back gate", "pichla gate", "pichhla gate", "pichle gate", "pichhle gate", "rear gate",
    "(?:peeche|piche|peechhe|pichhe) (?:wala|wale|vala|ka) gate",
  ],
  "Main Gate": ["main gate", "mein gate", "main get", "front gate", "gate(?! \\d)"],
  Quadrangle: ["quadrangle", "(?<!swiggy )quad(?! app)"],
  Amphitheatre: ["amphitheatre", "amphitheater", "amphi theatre", "amphi theater", "amphi"],
};

const HOSTEL_ORDINALS: Record<string, string> = {
  "1": "pehla|pehle|pahla|first|1st",
  "2": "doosra|dusra|doosre|dusre|second|2nd",
  "3": "teesra|tisra|teesre|tisre|third|3rd",
  "4": "chautha|chotha|chauthe|fourth|4th",
  "5": "paanchva|panchva|panchwa|paanchwa|fifth|5th",
  "6": "chhatha|chhata|chatha|chhathe|sixth|6th",
};

type PlaceTerm = { pattern: RegExp; campusId: string | null; hubIds: string[] };

function hubAliases(name: string): string[] {
  const hostel = /^hostel (\d)$/i.exec(name);
  if (hostel) {
    const n = hostel[1];
    const ordinal = HOSTEL_ORDINALS[n];
    return [
      `hostel (?:no |number |num )?${n}`,
      `hostel${n}`,
      `h${n}`,
      ...(ordinal ? [`(?:${ordinal}) hostel`] : []),
    ];
  }
  return HUB_ALIASES[name] ?? [];
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordPattern = (fragment: string) => new RegExp(`\\s(?:${fragment})(?=\\s)`, "g");

/**
 * Hub and campus terms, most specific first. Hubs that share a name across
 * campuses ("Main Gate") share one term, so the term stays ambiguous until a
 * campus resolves it.
 */
const PLACE_TERMS: readonly PlaceTerm[] = (() => {
  const terms: { fragment: string; campusId: string | null; hubIds: string[] }[] = [];
  const byName = new Map<string, string[]>();
  for (const hub of CAMPUS_HUBS) {
    if (!hub.campusShortName) continue; // Legacy demo hubs match by name below.
    byName.set(hub.name, [...(byName.get(hub.name) ?? []), hub.id]);
  }
  for (const [name, hubIds] of byName) {
    for (const alias of hubAliases(name)) terms.push({ fragment: alias, campusId: null, hubIds });
  }
  for (const campus of DEMO_CAMPUSES) {
    if (!campus.shortName) continue;
    const names = [campus.shortName.toLowerCase(), ...(CAMPUS_ALIASES[campus.shortName] ?? [])];
    if (campus.officialName) names.push(normalizeQuery(campus.officialName).trim());
    for (const name of names) terms.push({ fragment: escape(name), campusId: campus.id, hubIds: [] });
  }
  // Longer phrases first, so "back gate" wins over a bare "gate". Lookarounds do not count.
  const weight = (fragment: string) => fragment.replace(/\(\?<?[!=][^)]*\)/g, "").length;
  terms.sort((a, b) => weight(b.fragment) - weight(a.fragment));
  return terms.map((term) => ({ pattern: wordPattern(term.fragment), campusId: term.campusId, hubIds: term.hubIds }));
})();

const PLACE_HUB_IDS = new Set(PLACE_TERMS.flatMap((term) => term.hubIds));
const INSTITUTION = "tiss|tata institute of social sciences|tata institute";

type PlaceMatch = { campusId?: string; hubIds?: string[]; hubId?: string | null; rest: string };

/**
 * Reads campus and hub references. Returns the text with those words removed,
 * so other rules (meal times, restaurant names) do not re-read them.
 */
function parsePlaces(text: string, vocabulary: CatalogVocabulary): PlaceMatch {
  let rest = text.replace(wordPattern(INSTITUTION), " ");
  const known = new Set(vocabulary.hubs.map((hub) => hub.id));
  const campuses = new Set<string>();
  const groups: string[][] = [];
  for (const term of PLACE_TERMS) {
    term.pattern.lastIndex = 0;
    if (!term.pattern.test(rest)) continue;
    rest = rest.replace(term.pattern, " ");
    if (term.campusId) campuses.add(term.campusId);
    const hubIds = term.hubIds.filter((id) => known.has(id));
    if (hubIds.length > 0) groups.push(hubIds);
  }

  // Legacy hubs ("Gate 2", "Hostel B Lobby") by name or id. A name shared by
  // several hubs stays ambiguous.
  const legacy = vocabulary.hubs.filter((hub) => !PLACE_HUB_IDS.has(hub.id));
  for (const id of matchList(rest, legacy)) {
    const name = legacy.find((hub) => hub.id === id)!.name.toLowerCase();
    const sameName = legacy.filter((hub) => hub.name.toLowerCase() === name).map((hub) => hub.id);
    groups.push(sameName);
  }

  const explicitCampus = campuses.size === 1 ? [...campuses][0] : undefined;
  const narrowed = groups.map((ids) => {
    if (!explicitCampus) return ids;
    const onCampus = ids.filter((id) => campusOfHub(id) === explicitCampus);
    return onCampus.length > 0 ? onCampus : ids;
  });
  const hubIds = [...new Set(narrowed.flat())];

  const match: PlaceMatch = { rest };
  if (hubIds.length > 0) {
    match.hubIds = hubIds;
    match.hubId = hubIds.length === 1 ? hubIds[0] : null;
  }
  const hubCampuses = new Set(hubIds.map(campusOfHub).filter((id): id is string => id !== null));
  if (match.hubId && hubCampuses.size === 1) match.campusId = [...hubCampuses][0];
  else if (explicitCampus) match.campusId = explicitCampus;
  else if (hubIds.length > 0 && hubCampuses.size === 1 && hubIds.every((id) => campusOfHub(id) !== null)) {
    match.campusId = [...hubCampuses][0];
  }
  return match;
}

/** Meal times, most specific first. Chai alone suggests breakfast. */
const MEAL_TIMES: [string, GuideMealTime][] = [
  ["late night|late nite|midnight|after midnight|raat ko|raat mein|raat me|night snack", "late"],
  ["dinner|raat ka khana|raat ke khane|supper|shaam ka khana", "dinner"],
  ["lunch|lunch break|dopahar|dopehar|dopahar ka khana|afternoon", "lunch"],
  ["breakfast|nashta|nashte|naashta|subah|morning", "breakfast"],
  ["chai|tea", "breakfast"],
];

const SCHEDULE = [
  "schedule|scheduled|scheduling|plan|planning|book|booking|reserve|reservation|pre order|preorder|order ahead|baad mein|baad me|pehle se|slot|slots|window|in advance",
  // "Lunch before my lecture", "class se pehle".
  "before (?:my |the |a |next )?(?:lecture|lectures|class|classes|lab|seminar|exam)",
  "(?:lecture|class|lab|seminar|exam) (?:se|ke) (?:pehle|pahle)",
].join("|");

// ---------------------------------------------------------------------------
// Clock times. A time needs am/pm, a "12:30" form, "baje", a spoken fraction
// ("saade 12", "dedh baje") or an "at"/"@" cue, so budgets ("150 ke andar",
// "₹120") are never read as times. Output is campus-local "HH:mm".
// ---------------------------------------------------------------------------

const HOUR_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, che: 6, saat: 7, aath: 8,
  nau: 9, das: 10, gyarah: 11, gyara: 11, barah: 12, baarah: 12, bara: 12,
};
const HOUR = `\\d{1,2}|${Object.keys(HOUR_WORDS).join("|")}`;
const NIGHT_CUE = words("raat|night|late night|midnight|tonight");
const MORNING_CUE = words("breakfast|morning|subah|nashta|nashte|naashta");
const NOT_MONEY = "(?!\\s+(?:sau|hazar|hazaar|rs|inr|rupees|rupee|rupaye)(?=\\s))";

/** Spoken fractions: "saade 12" = 12:30, "sawa 1" = 1:15, "paune 2" = 1:45. [minutes, offset] */
const FRACTIONS: Record<string, [number, number]> = {
  saade: [30, 0], sade: [30, 0], saadhe: [30, 0], sadhe: [30, 0],
  sawa: [15, 0], sava: [15, 0], savaa: [15, 0],
  paune: [0, -15], pauna: [0, -15], pone: [0, -15],
};
/** "dedh baje" = 1:30, "dhai baje" = 2:30. */
const HALF_PAST: Record<string, number> = { dedh: 1, derh: 1, dhai: 2, dhaai: 2, dhaayi: 2 };

type TimeParts = { hour: string; minute: number; meridiem?: string; offset: number };

const TIME_PATTERNS: { pattern: RegExp; read: (match: RegExpMatchArray) => TimeParts }[] = [
  // "1 pm", "1pm", "1:30 pm", "7 a m".
  {
    pattern: new RegExp(`\\s(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a m|p m)(?=\\s)`),
    read: (m) => ({ hour: m[1], minute: Number(m[2] ?? 0), meridiem: m[3], offset: 0 }),
  },
  // "saade 12", "sawa 1", "paune 2 baje". "saade teen sau" stays a budget.
  {
    pattern: new RegExp(`\\s(${Object.keys(FRACTIONS).join("|")})\\s+(${HOUR})(?=\\s)${NOT_MONEY}`),
    read: (m) => ({ hour: m[2], minute: FRACTIONS[m[1]][0], offset: FRACTIONS[m[1]][1] }),
  },
  // "dedh baje". "dedh sau" stays a budget.
  {
    pattern: new RegExp(`\\s(${Object.keys(HALF_PAST).join("|")})\\s+baje(?=\\s)`),
    read: (m) => ({ hour: String(HALF_PAST[m[1]]), minute: 30, offset: 0 }),
  },
  // "13:00", "12:30 baje".
  { pattern: /\s(\d{1,2}):(\d{2})(?=\s)/, read: (m) => ({ hour: m[1], minute: Number(m[2]), offset: 0 }) },
  // "1 baje", "do baje".
  { pattern: new RegExp(`\\s(${HOUR})\\s+baje(?=\\s)`), read: (m) => ({ hour: m[1], minute: 0, offset: 0 }) },
  // "at 1", "@ 7".
  { pattern: new RegExp(`\\sat\\s+(\\d{1,2})(?=\\s)${NOT_MONEY}`), read: (m) => ({ hour: m[1], minute: 0, offset: 0 }) },
];

export type ParsedTime = { time: string; night: boolean };

/**
 * Reads one clock time. Bare hours follow campus meal habits: 1–6 are
 * afternoon, 7–11 are morning only with a breakfast cue, 12 is noon; with a
 * night cue ("raat ko 2 baje") 12–5 are after midnight. Impossible times are
 * ignored.
 */
export function parseTime(text: string): ParsedTime | null {
  for (const { pattern, read } of TIME_PATTERNS) {
    const match = text.match(pattern);
    if (!match) continue;
    const { hour: hourText, minute, meridiem, offset } = read(match);
    const rawHour = HOUR_WORDS[hourText] ?? Number(hourText);
    if (!Number.isInteger(rawHour) || minute > 59) return null;
    let hour: number;
    let night = false;
    if (meridiem) {
      if (rawHour < 1 || rawHour > 12) return null;
      hour = (rawHour % 12) + (meridiem.startsWith("p") ? 12 : 0);
    } else if (rawHour === 0 || (rawHour >= 13 && rawHour <= 23)) {
      hour = rawHour;
    } else if (rawHour < 1 || rawHour > 23) {
      return null;
    } else if (has(text, NIGHT_CUE) && (rawHour === 12 || rawHour <= 5)) {
      hour = rawHour % 12;
      night = true;
    } else if (rawHour <= 6) {
      hour = rawHour + 12;
    } else if (rawHour <= 11) {
      hour = has(text, MORNING_CUE) ? rawHour : rawHour + 12;
    } else {
      hour = 12;
    }
    const total = (((hour * 60 + minute + offset) % 1440) + 1440) % 1440;
    const pad = (value: number) => String(value).padStart(2, "0");
    return { time: `${pad(Math.floor(total / 60))}:${pad(total % 60)}`, night };
  }
  return null;
}

/** "13:30" → "1:30 PM". */
export function formatClock(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function parseMealTime(text: string): GuideMealTime | undefined {
  return MEAL_TIMES.find(([pattern]) => has(text, words(pattern)))?.[1];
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

  const places = parsePlaces(text, vocabulary);
  if (places.campusId !== undefined) set.campusId = places.campusId;
  if (places.hubIds !== undefined) {
    set.mentionedHubIds = places.hubIds;
    set.hubId = places.hubId ?? null;
  }

  // Restaurant names ("Midnight Biryani") are not meal times.
  let rest = places.rest;
  for (const restaurant of vocabulary.restaurants) {
    rest = rest.split(normalizeQuery(restaurant.name).trimEnd()).join(" ");
  }
  const mealTime = parseMealTime(rest);
  if (mealTime !== undefined) set.mealTime = mealTime;
  if (has(rest, words(SCHEDULE))) set.wantsSchedule = true;
  const time = parseTime(rest);
  if (time) {
    set.desiredTime = time.time;
    // "raat ko 2 baje kuch" is when they eat tonight, not a request to order ahead.
    if (!time.night) set.wantsSchedule = true;
  }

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
  const base = parsed.reset || !previous ? DEFAULT_INTENT : { ...DEFAULT_INTENT, ...previous };
  const merged: GuideIntent = { ...base, ...parsed.set };
  // A new meal without a time drops the old time ("lunch at 1" → "make it dinner").
  if (parsed.set.mealTime !== undefined && parsed.set.desiredTime === undefined) merged.desiredTime = null;
  if (merged.zeroDelivery) merged.poolOnly = true;
  // A campus named on its own narrows the hubs mentioned earlier ("main gate"
  // → "New Campus"), and drops hubs that are on another campus.
  if (parsed.set.campusId && parsed.set.mentionedHubIds === undefined) {
    const onCampus = base.mentionedHubIds.filter((id) => campusOfHub(id) === parsed.set.campusId);
    merged.mentionedHubIds = onCampus;
    merged.hubId = onCampus.length === 1 ? onCampus[0] : null;
  }
  return merged;
}
