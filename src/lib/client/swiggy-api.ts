/**
 * Read-only Swiggy discovery (Worker B's routes). Connecting Swiggy is separate
 * from signing in to Quad: it needs a Quad account, and authorization happens
 * on Swiggy's own page. Nothing here can add to a cart or place an order.
 */
import { request } from "./api";
import type {
  SwiggyConnect,
  SwiggyMenu,
  SwiggyRestaurantList,
  SwiggyStatus,
  SwiggyDishList,
} from "@/lib/swiggy/types";

export type * from "@/lib/swiggy/types";

const q = (params: Record<string, string | number | boolean | null | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");

export const swiggyApi = {
  status: () => request<SwiggyStatus>("/api/swiggy/status"),
  connect: (body: SwiggyConnect) => request<{ authorizeUrl: string }>("/api/swiggy/connect", { method: "POST", json: body }),
  disconnect: () => request<SwiggyStatus>("/api/swiggy/connection", { method: "DELETE" }),
  restaurants: (campusId: string, query: string, offset?: string | number | null, signal?: AbortSignal) =>
    request<SwiggyRestaurantList>(`/api/swiggy/restaurants?${q({ campusId, query, offset })}`, { signal }),
  menu: (id: string, campusId: string, page = 1) =>
    request<SwiggyMenu>(`/api/swiggy/restaurants/${encodeURIComponent(id)}/menu?${q({ campusId, page })}`),
  dishes: (campusId: string, query: string, veg?: boolean, offset?: string | number | null, signal?: AbortSignal) =>
    request<SwiggyDishList>(`/api/swiggy/dishes?${q({ campusId, query, veg, offset })}`, { signal }),
};

/** Only same-origin authorize redirects to Swiggy's own host are followed. */
export function isSwiggyAuthorizeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "mcp.swiggy.com" || parsed.hostname.endsWith(".swiggy.com"));
  } catch {
    return false;
  }
}
