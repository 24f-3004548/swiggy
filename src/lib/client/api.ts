/**
 * Browser calls to Worker B's same-origin JSON API. Success bodies are the
 * object itself; failures carry `{ error: { code, message } }` with safe copy.
 */
import type { Preferences } from "@/lib/demo/preferences";
import type {
  AnalyticsDataset,
  AnalyticsRange,
  AnalyticsResponse,
  GuideEvent,
  GuideRequest,
  GuideResponse,
  SuggestionsResponse,
} from "./guide-types";
import type { CheckoutResult, OrderList, OrderResult, PickupAssistance } from "./order-types";
import type { PoolChange, PoolCreate, PoolList, PoolResult, PulseFeed } from "./pool-types";
import type { Cart, CartLine, Catalog, Session } from "./types";

import { demoTab } from "./demo-mode";

const TIMEOUT_MS = 10_000;
export const SESSION_INVALID_EVENT = "quad:session-invalid";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The parsed error body, for routes that return extra fields (e.g. alternatives). */
    readonly body: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The endpoint is missing or the server can't serve it (unconfigured, down). */
  get unavailable() {
    return this.status === 0 || this.status === 404 || this.status === 501 || this.status === 503;
  }
}

const FALLBACK_MESSAGE = "Something went wrong. Try again.";

export async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const { json, signal: callerSignal, ...rest } = init ?? {};
  // A caller can cancel an obsolete request; that is not a connection failure.
  const onCallerAbort = () => controller.abort();
  callerSignal?.addEventListener("abort", onCallerAbort);
  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      credentials: demoTab() ? "omit" : "same-origin",
      cache: "no-store",
      signal: controller.signal,
      headers: json === undefined ? rest.headers : { "content-type": "application/json", ...rest.headers },
      body: json === undefined ? rest.body : JSON.stringify(json),
    });
  } catch {
    if (callerSignal?.aborted) throw new ApiError(0, "aborted", "Cancelled.");
    throw new ApiError(0, "network", "Couldn't reach Quad. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }

  if (response.status === 204) return null as T;

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON (e.g. an HTML 404 before the route exists). Handled below.
  }

  if (!response.ok) {
    if (response.status === 401 && path !== "/api/session" && typeof window !== "undefined") {
      window.dispatchEvent(new Event(SESSION_INVALID_EVENT));
    }
    const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    throw new ApiError(
      response.status,
      typeof error?.code === "string" ? error.code : `http_${response.status}`,
      typeof error?.message === "string" ? error.message : FALLBACK_MESSAGE,
      body,
    );
  }
  if (body === null || typeof body !== "object") {
    throw new ApiError(response.status, "invalid_response", FALLBACK_MESSAGE);
  }
  return body as T;
}

export const api = {
  getSession: () => request<Session>("/api/session"),
  signIn: (email: string, password: string) =>
    request<Session>("/api/session", { method: "POST", json: { email, password } }),
  signOut: () => request<Session>("/api/session", { method: "DELETE" }),
  putPreferences: (preferences: Preferences) =>
    request<Preferences>("/api/preferences", { method: "PUT", json: preferences }),
  getCatalog: (hubId: string) =>
    request<Catalog>(`/api/catalog?hubId=${encodeURIComponent(hubId)}`),
  getCart: (hubId: string) => request<Cart>(`/api/cart?hubId=${encodeURIComponent(hubId)}`),
  putCart: (hubId: string, version: number, lines: CartLine[]) =>
    request<Cart>("/api/cart", { method: "PUT", json: { hubId, version, lines } }),
  listPools: (hubId: string) => request<PoolList>(`/api/pools?hubId=${encodeURIComponent(hubId)}`),
  getPool: (id: string) => request<PoolResult>(`/api/pools/${encodeURIComponent(id)}`),
  createPool: (body: PoolCreate) => request<PoolResult>("/api/pools", { method: "POST", json: body }),
  joinPool: (id: string, change: PoolChange) =>
    request<PoolResult>(`/api/pools/${encodeURIComponent(id)}/join`, { method: "POST", json: change }),
  leavePool: (id: string, change: PoolChange) =>
    request<PoolResult>(`/api/pools/${encodeURIComponent(id)}/leave`, { method: "POST", json: change }),
  getPulse: (hubId: string) => request<PulseFeed>(`/api/pulse?hubId=${encodeURIComponent(hubId)}`),
  getCheckout: (poolId: string) => request<CheckoutResult>(`${checkoutPath(poolId)}`),
  setEqualSplit: (poolId: string, body: { equal: boolean; version: number; requestId: string }) =>
    request<CheckoutResult>(`${checkoutPath(poolId)}/split`, { method: "PUT", json: body }),
  setSharedPortions: (poolId: string, body: { itemId: string; portions: number; version: number; requestId: string }) =>
    request<CheckoutResult>(`${checkoutPath(poolId)}/shared`, { method: "PUT", json: body }),
  confirmCheckout: (poolId: string, body: { quoteVersion: number; requestId: string }) =>
    request<CheckoutResult>(`${checkoutPath(poolId)}/confirm`, { method: "POST", json: body }),
  payCheckout: (poolId: string, body: { quoteVersion: number; requestId: string }) =>
    request<CheckoutResult>(`${checkoutPath(poolId)}/pay`, { method: "POST", json: body }),
  withdrawCheckout: (poolId: string, body: { version: number; requestId: string }) =>
    request<CheckoutResult>(`${checkoutPath(poolId)}/withdraw`, { method: "POST", json: body }),
  listOrders: () => request<OrderList>("/api/orders"),
  getOrder: (id: string) => request<OrderResult>(`/api/orders/${encodeURIComponent(id)}`),
  setPickup: (id: string, body: { assistance: PickupAssistance; alternateHubId: string | null; requestId: string }) =>
    request<OrderResult>(`/api/orders/${encodeURIComponent(id)}/pickup`, { method: "PUT", json: body }),
  askFoodGuide: (body: GuideRequest, signal?: AbortSignal) =>
    request<GuideResponse>("/api/food-guide", { method: "POST", json: body, signal }),
  getGuideSuggestions: (hubId: string) =>
    request<SuggestionsResponse>(`/api/food-guide/suggestions?hubId=${encodeURIComponent(hubId)}`),
  sendGuideEvent: (body: GuideEvent) => request<null>("/api/food-guide/events", { method: "POST", json: body }),
  getAnalytics: (range: AnalyticsRange, dataset: AnalyticsDataset) =>
    request<AnalyticsResponse>(`/api/admin/analytics?range=${range}&dataset=${dataset}`),
  acknowledgeAdjustments: (id: string, body: { requestId: string }) =>
    request<OrderResult>(`/api/orders/${encodeURIComponent(id)}/adjustments/acknowledge`, { method: "POST", json: body }),
  collectOrder: (id: string, body: { code: string; requestId: string }) =>
    request<OrderResult>(`/api/orders/${encodeURIComponent(id)}/collect`, { method: "POST", json: body }),
};

function checkoutPath(poolId: string) {
  return `/api/pools/${encodeURIComponent(poolId)}/checkout`;
}
