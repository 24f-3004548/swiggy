/**
 * Swiggy discovery shared contract (issue #4). Worker B owns these definitions.
 *
 * Verified against https://mcp.swiggy.com (2026-12-22):
 * - Every call needs a per-user OAuth 2.1 + PKCE (S256) access token. An
 *   unauthenticated `initialize` returns 401 with
 *   `resource_metadata="https://mcp.swiggy.com/.well-known/oauth-protected-resource"`.
 *   There is no anonymous guest mode: "guest" in the docs means a signed-in
 *   Swiggy user browsing by coordinates instead of a saved address.
 * - Dynamic client registration at https://mcp.swiggy.com/auth/register;
 *   redirect URIs must be HTTPS or http://localhost (exact match).
 * - Sign-in is on Swiggy's own page (phone + OTP). Quad never sees it.
 * - Access tokens last 5 days; refresh tokens rotate; 419 means the session
 *   was revoked and needs a fresh authorization.
 * - Production access is invite-based; until a deployment is allowlisted,
 *   live calls can fail even after sign-in. Every failure is reported, never
 *   papered over with invented data.
 *
 * Routes (account mode; Quad sign-in required; read-only):
 *   GET    /api/swiggy/status                          → SwiggyStatus
 *   POST   /api/swiggy/connect      SwiggyConnect      → { authorizeUrl } (open it in the same tab)
 *   GET    /api/swiggy/callback?code&state             → 302 to returnTo with ?swiggy=connected|denied|error
 *   DELETE /api/swiggy/connection                      → SwiggyStatus (disconnected)
 *   GET    /api/swiggy/restaurants?campusId&query&offset         → SwiggyRestaurantList
 *   GET    /api/swiggy/restaurants/:id/menu?campusId&page        → SwiggyMenu
 *   GET    /api/swiggy/dishes?campusId&query&veg&offset          → SwiggyDishList
 * Errors: 401 unauthenticated (Quad), 409 swiggy_not_connected, 409 swiggy_expired,
 * 422 location_unavailable, 429 rate_limited (retryAfterSeconds), 503 swiggy_unavailable.
 *
 * Nothing here can add to a Swiggy cart, place an order or pay. Live listings
 * are display-only and never enter Quad's simulated checkout.
 */

export type SwiggyConnectionState = "disconnected" | "connected" | "expired" | "unavailable";

export type SwiggyStatus = {
  state: SwiggyConnectionState;
  /** Always false: Swiggy MCP has no unauthenticated access. */
  guestDiscovery: false;
  /** When the current access token expires (refreshed automatically before then). */
  expiresAt: string | null;
  /** Set when state is "unavailable", e.g. the server is not configured for this deployment. */
  reason: string | null;
  attribution: "Powered by Swiggy";
};

export type SwiggyConnect = {
  /** Same-origin path to return to after Swiggy sign-in, e.g. "/discover". */
  returnTo?: string;
};

/** The location sent to Swiggy: a campus reference point, never a student's position. */
export type DiscoveryLocation = {
  campusId: string;
  label: string;
  latitude: number;
  longitude: number;
  precision: "campus";
  verification: "verified" | "single_source";
};

export type ProviderProvenance = {
  source: "swiggy_live";
  provider: "Swiggy";
  attribution: "Powered by Swiggy";
  fetchedAt: string;
  location: DiscoveryLocation;
};

export type SwiggyRestaurant = {
  /** Provider id. Never mapped onto a Quad restaurant id. */
  providerId: string | null;
  name: string;
  cuisines: string[];
  areaName: string | null;
  rating: number | null;
  /** As reported by Swiggy, e.g. "₹300 for two". */
  costForTwo: string | null;
  distanceKm: number | null;
  /** As reported; null when Swiggy did not supply it. Never estimated by Quad. */
  deliveryTime: { minutes: number | null; range: string | null };
  veg: boolean | null;
  offer: string | null;
  imageUrl: string | null;
  availability: "open" | "closed" | "unavailable" | "unknown";
  nextOpenTime: string | null;
};

export type SwiggyRestaurantList = ProviderProvenance & {
  query: string;
  restaurants: SwiggyRestaurant[];
  nextOffset: string | number | null;
  hasMore: boolean;
};

/**
 * Swiggy's documentation does not state the price unit, so prices are passed
 * through exactly as reported and labelled; Quad never converts them to paise
 * or uses them in its own quotes.
 */
export type ProviderPrice = { amount: number; unit: "as_reported" };

export type SwiggyDish = {
  providerId: string | null;
  name: string;
  description: string | null;
  price: ProviderPrice | null;
  veg: boolean | null;
  inStock: boolean | null;
  imageUrl: string | null;
  restaurant: { providerId: string | null; name: string | null };
};

export type SwiggyDishList = ProviderProvenance & {
  query: string;
  dishes: SwiggyDish[];
  nextOffset: string | number | null;
  hasMore: boolean;
};

export type SwiggyMenu = ProviderProvenance & {
  restaurant: { providerId: string; name: string; areaName: string | null; isOpen: boolean | null; deliveryTime: string | null };
  categories: { title: string; dishes: SwiggyDish[]; hasMoreDishes: boolean }[];
  page: number;
  hasMore: boolean;
};

export type SwiggyErrorCode =
  | "swiggy_not_connected"
  | "swiggy_expired"
  | "swiggy_unavailable"
  | "location_unavailable"
  | "rate_limited";
