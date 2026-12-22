/**
 * Read-only Swiggy MCP adapter. It discovers what the authorized server
 * actually offers, keeps only allowlisted tools that are annotated read-only
 * and callable with a text query, validates every response and returns
 * display-only listings. It never calls cart, order, address, coupon or
 * payment tools, and user text never chooses a tool or destination.
 */
import { z } from "zod";
import { ProviderError } from "@/lib/food-guide/provider";
import type { LiveListing } from "@/lib/food-guide/types";
import { listingsPayloadSchema, queryInputSchema, type RawListing } from "./schemas";
import type { McpCapabilities, McpSession, McpToolDefinition } from "./types";

/** The only tools this app may call. All are reads; nothing here touches carts, orders, addresses or payment. */
export const READ_ONLY_ALLOWLIST = ["search_menu", "search_restaurants", "get_restaurant_menu"] as const;
export type ReadOnlyTool = (typeof READ_ONLY_ALLOWLIST)[number];

/** Text-query search tools, in order of preference. */
const QUERY_SEARCH_TOOLS = ["search_menu", "search_restaurants"] as const;

export const MCP_CALL_TIMEOUT_MS = 3500;
const MAX_LISTINGS = 5;

const objectInputSchema = z.object({
  type: z.literal("object"),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string()).optional(),
});

/**
 * Checks one allowlisted tool as the server describes it: it must be offered,
 * not annotated as writing or destructive, take an object input, and require
 * nothing beyond the inputs this app sends. Anything not on the allowlist is
 * refused regardless of its annotations.
 */
export function checkReadOnlyTool(
  tools: readonly McpToolDefinition[],
  name: string,
  provided: readonly string[],
  requiredFieldAlternatives: Readonly<Record<string, readonly string[]>> = {},
): { ok: true; tool: McpToolDefinition } | { ok: false; reason: string } {
  if (!(READ_ONLY_ALLOWLIST as readonly string[]).includes(name)) return { ok: false, reason: "not on the read-only allowlist" };
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return { ok: false, reason: "not offered by this server" };
  if (tool.annotations?.readOnlyHint === false || tool.annotations?.destructiveHint === true) {
    return { ok: false, reason: "not annotated as read-only" };
  }
  const input = objectInputSchema.safeParse(tool.inputSchema);
  if (!input.success) return { ok: false, reason: "input schema is not an object" };
  const extra = (input.data.required ?? []).filter((field) => {
    if (provided.includes(field)) return false;
    const alternatives = requiredFieldAlternatives[field];
    return !alternatives?.every((alternative) => {
      if (!provided.includes(alternative)) return false;
      const property = input.data.properties?.[alternative];
      // Swiggy's menu schema may omit coordinates even though its docs accept them.
      if (property === undefined) return true;
      const isNumber = z.object({ type: z.literal("number") }).passthrough().safeParse(property).success;
      return isNumber;
    });
  });
  if (extra.length > 0) return { ok: false, reason: `requires inputs this app does not collect: ${extra.join(", ")}` };
  return { ok: true, tool };
}

/**
 * Picks the preferred text-search tool. `provided` lists the inputs the caller
 * will send; a tool requiring anything else is refused.
 */
export function discoverCapabilities(
  tools: readonly McpToolDefinition[],
  provided: readonly string[] = ["query"],
): McpCapabilities {
  const refused: McpCapabilities["refused"] = [];
  let searchTool: string | null = null;
  for (const name of QUERY_SEARCH_TOOLS) {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) continue;
    if (tool.annotations?.readOnlyHint === false || tool.annotations?.destructiveHint === true) {
      refused.push({ name, reason: "not annotated as read-only" });
      continue;
    }
    if (!queryInputSchema.safeParse(tool.inputSchema).success) {
      refused.push({ name, reason: "input schema has no text query" });
      continue;
    }
    const check = checkReadOnlyTool(tools, name, provided);
    if (!check.ok) {
      refused.push({ name, reason: check.reason });
      continue;
    }
    searchTool ??= name;
  }
  return { searchTool, refused };
}

export function payloadOf(result: { structuredContent?: unknown; content?: unknown }): unknown {
  const structured = result.structuredContent;
  if (structured !== undefined && structured !== null) {
    const empty = (Array.isArray(structured) || typeof structured === "object") && Object.keys(structured).length === 0;
    if (!empty) return structured;
  }
  if (Array.isArray(result.content)) {
    const text = result.content.find(
      (block): block is { type: "text"; text: string } =>
        typeof block === "object" && block !== null && (block as { type?: unknown }).type === "text",
    );
    if (text) {
      try {
        return JSON.parse(text.text);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function safeUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "swiggy.com" || url.hostname.endsWith(".swiggy.com"))
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function toListing(raw: RawListing): LiveListing {
  const restaurant =
    raw.restaurantName ?? raw.restaurant_name ?? (typeof raw.restaurant === "string" ? raw.restaurant : raw.restaurant?.name) ?? "";
  return {
    name: raw.name,
    restaurantName: restaurant,
    pricePaise: raw.price === undefined ? null : Math.round(raw.price * 100),
    url: safeUrl(raw.url),
  };
}

/** Searches with the discovered read-only tool. Throws ProviderError on any failure. */
export async function searchListings(session: McpSession, query: string): Promise<LiveListing[]> {
  const capabilities = discoverCapabilities(await session.listTools());
  if (!capabilities.searchTool) throw new ProviderError("unavailable");
  const result = await session.callTool(capabilities.searchTool, { query: query.slice(0, 200) }, MCP_CALL_TIMEOUT_MS);
  if (result.isError) throw new ProviderError("server");
  const parsed = listingsPayloadSchema.safeParse(payloadOf(result));
  if (!parsed.success) throw new ProviderError("invalid_response");
  return parsed.data.slice(0, MAX_LISTINGS).map(toListing);
}
