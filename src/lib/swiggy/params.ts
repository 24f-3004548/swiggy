/** Query-string validation for the Swiggy listing routes. */
import { MarketplaceError } from "@/lib/marketplace/errors";
import { locationUnavailable } from "./errors";
import { discoveryLocation } from "./location";
import type { DiscoveryLocation } from "./types";

const invalid = (message: string) => new MarketplaceError("invalid_request", message);

/** The campus reference point to search from; 422 when the campus has none we may use. */
export function parseCampus(params: URLSearchParams): DiscoveryLocation {
  const campusId = params.get("campusId")?.trim() ?? "";
  if (!/^[a-z0-9-]{1,64}$/.test(campusId)) throw invalid("Choose a campus.");
  const location = discoveryLocation(campusId);
  if (!location) throw locationUnavailable();
  return location;
}

export function parseQuery(params: URLSearchParams): string {
  const query = (params.get("query") ?? "").replace(/\s+/g, " ").trim();
  if (query.length < 1 || query.length > 80) throw invalid("Search for 1 to 80 characters.");
  return query;
}

/** Opaque pagination cursor from Swiggy's `nextOffset`. */
export function parseOffset(params: URLSearchParams): string | null {
  const offset = params.get("offset");
  if (offset === null || offset === "") return null;
  if (!/^[A-Za-z0-9_.:=-]{1,64}$/.test(offset)) throw invalid("That page of results is not valid.");
  return offset;
}

export function parsePage(params: URLSearchParams): number {
  const raw = params.get("page");
  if (raw === null || raw === "") return 1;
  if (!/^\d{1,3}$/.test(raw)) throw invalid("That menu page is not valid.");
  const page = Number(raw);
  if (page < 1 || page > 100) throw invalid("That menu page is not valid.");
  return page;
}

export function parseVeg(params: URLSearchParams): boolean {
  const raw = params.get("veg");
  if (raw === null || raw === "" || raw === "false" || raw === "0") return false;
  if (raw === "true" || raw === "1") return true;
  throw invalid("The veg filter must be true or false.");
}

export function parseRestaurantId(value: string): string {
  const id = value.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw invalid("That restaurant is not valid.");
  return id;
}
