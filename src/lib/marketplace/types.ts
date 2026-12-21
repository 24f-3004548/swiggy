import type { MenuItem, Restaurant } from "@/lib/demo/fixture";
import type { Preferences } from "@/lib/demo/preferences";
import type { Quote } from "@/lib/pricing";

export type { MenuItem, Restaurant } from "@/lib/demo/fixture";
export type { Preferences } from "@/lib/demo/preferences";
export type { Quote } from "@/lib/pricing";

export type CatalogItem = MenuItem & { available: boolean };

export type Catalog = {
  restaurants: Restaurant[];
  items: CatalogItem[];
};

export type CartLine = { itemId: string; quantity: number };

export type Cart = {
  hubId: string;
  restaurantId: string | null;
  lines: CartLine[];
  version: number;
  /** Single-student estimate in paise. Null when the cart is empty. */
  quote: Quote | null;
};

export type Session = {
  mode: "demo" | "account";
  signedIn: boolean;
  preferences: Preferences | null;
  /** Stable owner scope for private browser state. Never an authorization input. */
  userId?: string | null;
  /** From app_metadata.role. Null when signed out or in demo mode. */
  role?: "student" | "admin" | null;
};

/** Body of PUT /api/cart. Prices are never accepted from the client. */
export type CartUpdate = {
  hubId: string;
  version: number;
  lines: CartLine[];
};

export type ApiErrorCode =
  | "invalid_request"
  | "unknown_hub"
  | "unauthenticated"
  | "invalid_credentials"
  | "rate_limited"
  | "forbidden"
  | "accounts_unavailable"
  | "stale_version"
  | "unknown_item"
  | "item_unavailable"
  | "hub_not_served"
  | "mixed_restaurants"
  | "unknown_pool"
  | "unknown_restaurant"
  | "pool_full"
  | "pool_closed"
  | "membership_conflict"
  | "cart_conflict"
  | "request_conflict"
  | "unknown_checkout"
  | "unknown_order"
  | "checkout_closed"
  | "not_confirmed"
  | "quote_changed"
  | "invalid_split"
  | "invalid_pickup_code"
  | "pickup_locked"
  | "pickup_not_ready"
  | "unknown_query"
  | "internal_error";

export type ApiError = { error: { code: ApiErrorCode; message: string } };
