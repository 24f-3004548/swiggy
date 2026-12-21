/**
 * Round 5 Food Guide contract. Provider-independent: the UI never sees
 * Sarvam or Swiggy MCP formats. Every amount is integer paise computed in code
 * by the pricing engine from catalog records. Model output can shape intent
 * and wording only; it never sets prices, availability or pool data.
 */
import type { DietaryPreference } from "@/lib/demo/preferences";
import type { DietaryTag } from "@/lib/demo/fixture";

export type GuideSort = "best" | "cheapest";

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
  /** A hub named in the query, e.g. "near Gate 2". Null means the request hub. */
  hubId: string | null;
  sort: GuideSort;
};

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
  pricePaise: number | null;
  url: string | null;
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
  results: GuideResult[];
  followUps: { label: string; query: string }[];
  liveListings: LiveListing[];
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
