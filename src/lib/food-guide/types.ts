/**
 * Round 5 Food Guide contract. Provider-independent: the UI never sees
 * Sarvam or Swiggy MCP formats. Every amount is integer paise computed in code
 * by the pricing engine from catalog records. Model output can shape intent
 * and wording only; it never sets prices, availability or pool data.
 */
import type { DietaryPreference } from "@/lib/demo/preferences";
import type { DietaryTag } from "@/lib/demo/fixture";

export type GuideSort = "best" | "cheapest";
export type GuideMealTime = "breakfast" | "lunch" | "dinner" | "late";

export type GuideIntent = {
  /** Maximum complete estimate (food, packaging, tax and delivery), in paise. */
  budgetPaise: number | null;
  dietary: DietaryPreference | null;
  /** Catalog categories, e.g. "Biryani", "Momos", "Desserts". */
  categories: string[];
  restaurantIds: string[];
  /** Free-text dish words matched against names and descriptions, e.g. "paneer". */
  terms: string[];
  spicy: boolean | null;
  highProtein: boolean;
  filling: boolean;
  /** Only show meals with a pool the viewer can join or is in. */
  poolOnly: boolean;
  /** Only pools where joining brings delivery to ₹0. Implies poolOnly. */
  zeroDelivery: boolean;
  /** "with my roommate" → 2. Informational; pools still need real members. */
  groupSize: number | null;
  /**
   * The single, unambiguous hub the student named, e.g. "near Gate 2" or
   * "Hostel 5". Null when no hub was named or the name was ambiguous.
   * Results move to it only when it is on the same campus as the request hub.
   */
  hubId: string | null;
  sort: GuideSort;
  /** Campus the student referred to ("New Campus", "Hostel 5"). "TISS" alone sets none. Rules only. */
  campusId: string | null;
  /** Every hub the text could mean, e.g. both Main Gates for "main gate". Rules only. */
  mentionedHubIds: string[];
  mealTime: GuideMealTime | null;
  /** The student wants to order ahead ("schedule", "book", "pehle se"). */
  wantsSchedule: boolean;
  /** Campus-local "HH:mm" (24 h) the student named, e.g. "1 PM" → "13:00". Rules only. */
  desiredTime: string | null;
};

export type GuideHubOption = { hubId: string; campusId: string; label: string };

/** Pool summary the browser sends in demo mode only. Ignored for signed-in accounts. */
export type DemoPoolHint = {
  id: string;
  restaurantId: string;
  hubId: string;
  status: "OPEN" | "LOCKED" | "EXPIRED" | "CANCELLED";
  participants: number;
  capacity: number;
  closesAt: string;
  joined: boolean;
};

export type GuideRequest = {
  hubId: string;
  /** 1–200 characters. Never stored. */
  query: string;
  previous: GuideIntent | null;
  /** UUID reused on retry. */
  requestId: string;
  /** Demo mode only: the browser's simulated pools and cart restaurant. */
  demo?: { pools: DemoPoolHint[]; cartRestaurantId: string | null };
};

export type PriceBreakdown = {
  subtotalPaise: number;
  packagingPaise: number;
  taxPaise: number;
  /** Delivery if ordered alone (one participant). */
  soloDeliveryPaise: number;
  soloTotalPaise: number;
};

export type PoolOption = {
  poolId: string;
  participants: number;
  capacity: number;
  closesAt: string;
  joined: boolean;
  /** Per-student delivery after the viewer joins (or now, if already joined). */
  pooledDeliveryPaise: number;
  pooledTotalPaise: number;
  /** soloTotal − pooledTotal. An estimate from the simulated fee schedule. */
  estimatedSavingsPaise: number;
};

export type GuideResult = {
  itemId: string;
  name: string;
  description: string;
  restaurant: { id: string; name: string; cuisines: string[] };
  category: string;
  dietary: DietaryTag;
  spicy: boolean;
  /** Structured, labelled attributes only. Never inferred by a model. */
  attributes: { filling: boolean; highProtein: boolean; source: "simulated-catalog" | "database" };
  price: PriceBreakdown;
  /** Best real pool for this meal, if any. */
  pool: PoolOption | null;
  /**
   * Hypothetical estimate when the query names a group ("with my roommate"):
   * the per-student delivery if that many students started a pool. Not a real pool.
   */
  group: { size: number; deliveryPaise: number; totalPaise: number; estimatedSavingsPaise: number } | null;
  /** True when only the pooled estimate fits the budget. */
  fitsBudgetOnlyWithPool: boolean;
  /** True when the viewer's cart already holds this restaurant. */
  matchesCart: boolean;
  /** Short, code-generated explanations, e.g. "Under ₹150 with packaging, tax and delivery". */
  reasons: string[];
};

/** Read-only listing from a live provider. Not orderable in this app. */
export type LiveListing = {
  name: string;
  restaurantName: string;
  /** Always null for Swiggy: its price unit is undocumented, so it is never converted to paise. */
  pricePaise: number | null;
  /** The price exactly as Swiggy reported it, for display only ("as reported"). */
  providerPrice?: { amount: number; unit: "as_reported" } | null;
  url: string | null;
};

/**
 * A Zero-Wait pickup window suggested for a recommended restaurant at the
 * results hub. Read-only: Food Guide never reserves a window.
 */
export type GuideScheduleWindow = {
  /** Same as slotId. */
  id: string;
  slotId: string;
  hubId: string;
  campusId: string;
  restaurantId: string;
  restaurantName: string;
  /** ISO UTC. */
  startsAt: string;
  endsAt: string;
  estimatedArrival: { from: string; to: string };
  status: "open" | "limited";
  remaining: number | null;
  desiredTime: string | null;
  /** Solo estimate for the top recommended dish from this restaurant, priced with the hub's fee schedule. Never a reservation price. */
  estimatedTotalPaise: number;
  verified: true;
  simulated: true;
};

export type ProviderState = "unconfigured" | "ok" | "failed" | "skipped";

export type GuideResponse = {
  /** Server-issued ID for recommendation events. */
  queryId: string;
  intent: GuideIntent;
  /** Chip labels for the applied filters, e.g. ["Under ₹150", "Spicy", "Gate 2"]. */
  understood: string[];
  /** One or two sentences. Never contains model-written prices. */
  message: string;
  clarification: string | null;
  /**
   * The student named a hub or campus other than the one they are ordering
   * for. Results stay at the request hub; switching is the UI's job.
   */
  campusMismatch: { mentionedCampusId: string; mentionedHubId: string | null; currentCampusId: string } | null;
  /** A hub name that exists on more than one campus, e.g. "Main Gate". Results stay at the request hub. */
  hubAmbiguity: { label: string; options: GuideHubOption[] } | null;
  results: GuideResult[];
  followUps: { label: string; query: string }[];
  liveListings: LiveListing[];
  /** Zero-Wait windows at the results hub (account mode). Always an array; empty in demo mode. */
  zeroWaitWindows: GuideScheduleWindow[];
  provenance: {
    intent: "sarvam" | "rules";
    catalog: "database" | "demo";
    pools: "database" | "browser-demo" | "none";
  };
  providers: { sarvam: ProviderState; swiggyMcp: ProviderState };
  /** "live" when a configured provider contributed, otherwise "demo". */
  source: "live" | "demo";
  /** Set when a configured provider failed and the rules engine answered. */
  fallbackReason: string | null;
  generatedAt: string;
};

export type GuideSuggestion = { label: string; query: string };
export type SuggestionsResponse = { suggestions: GuideSuggestion[] };

export type GuideAction = "view_meal" | "view_restaurant" | "add_to_cart" | "review_pool" | "join_pool";
export type GuideEvent = { queryId: string; action: GuideAction; itemId: string | null };

export const GUIDE_QUERY_MAX_LENGTH = 200;
export const GUIDE_MAX_RESULTS = 6;
