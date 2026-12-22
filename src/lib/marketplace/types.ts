import type { OpsRole, OpsScope } from "@/lib/operations/types";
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
  /**
   * Primary role for navigation: "admin" when held, else the first operator
   * role, else "student". Null when signed out or in demo mode.
   */
  role?: OpsRole | null;
  /** Every role the account holds, from server-controlled assignments. Empty when signed out. */
  roles?: OpsRole[];
  /** Campuses, hubs and restaurants the operator roles cover. Null for students and signed-out sessions. */
  scope?: OpsScope | null;
  /** Set only by the student in their profile; null in demo mode, signed out, or when unset. */
  displayName?: string | null;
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
  // Zero-Wait (#8)
  | "slot_full"
  | "slot_expired"
  | "already_reserved"
  | "restaurant_unavailable"
  | "unknown_reservation"
  | "not_cancellable"
  | "no_proposed_change"
  // Routines (#9)
  | "unknown_routine"
  | "routine_limit"
  | "invalid_schedule"
  // Social, DineTogether, Circles (#10–#12)
  | "social_disabled"
  | "unknown_event"
  | "event_full"
  | "event_closed"
  | "unknown_person"
  | "cannot_block_self"
  | "unknown_report_target"
  | "unknown_report"
  | "unknown_circle"
  // Operations (#13–#15)
  | "unknown_entity"
  | "unknown_bag"
  | "not_verified"
  | "already_collected"
  | "unknown_batch"
  | "invalid_transition"
  | "unknown_notification"
  // Swiggy discovery (#4)
  | "swiggy_not_connected"
  | "swiggy_expired"
  | "swiggy_unavailable"
  | "location_unavailable"
  | "internal_error";

export type ApiError = {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Present on 429 responses from Swiggy discovery, mirroring the Retry-After header. */
    retryAfterSeconds?: number;
  };
};
