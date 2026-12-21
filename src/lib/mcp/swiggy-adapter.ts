/**
 * Read-only Swiggy MCP adapter. It discovers what the authorized server
 * actually offers, keeps only allowlisted tools that are annotated read-only
 * and callable with a text query, validates every response and returns
 * display-only listings. It never calls cart, order, address, coupon or
 * payment tools, and user text never chooses a tool or destination.
 */
import { ProviderError } from "@/lib/food-guide/provider";
import type { LiveListing } from "@/lib/food-guide/types";
import { listingsPayloadSchema, queryInputSchema, type RawListing } from "./schemas";
import type { McpCapabilities, McpSession, McpToolDefinition } from "./types";

/** The only tools this app may call, in order of preference. All are reads. */
export const READ_ONLY_ALLOWLIST = ["search_menu", "search_restaurants"] as const;

export const MCP_CALL_TIMEOUT_MS = 3500;
const MAX_LISTINGS = 5;

export function discoverCapabilities(tools: readonly McpToolDefinition[]): McpCapabilities {
  const refused: McpCapabilities["refused"] = [];
  let searchTool: string | null = null;
  for (const name of READ_ONLY_ALLOWLIST) {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) continue;
    if (tool.annotations?.readOnlyHint === false || tool.annotations?.destructiveHint === true) {
      refused.push({ name, reason: "not annotated as read-only" });
      continue;
    }
    const input = queryInputSchema.safeParse(tool.inputSchema);
    if (!input.success) {
      refused.push({ name, reason: "input schema has no text query" });
      continue;
    }
    const extra = (input.data.required ?? []).filter((field) => field !== "query");
    if (extra.length > 0) {
      refused.push({ name, reason: `requires inputs this app does not collect: ${extra.join(", ")}` });
      continue;
    }
    searchTool ??= name;
  }
  return { searchTool, refused };
}

function payloadOf(result: { structuredContent?: unknown; content?: unknown }): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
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
