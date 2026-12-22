import { describe, expect, it } from "vitest";
import { ProviderError } from "../../../src/lib/food-guide/provider";
import { getSwiggyMcpUrl, McpProviderError, parseRetryAfter } from "../../../src/lib/mcp/client";
import { FIXTURE_TOOLS, MockMcpSession } from "../../../src/lib/mcp/mock-adapter";
import {
  checkReadOnlyTool,
  discoverCapabilities,
  READ_ONLY_ALLOWLIST,
  searchListings,
} from "../../../src/lib/mcp/swiggy-adapter";

/** MCP adapter boundary, verified with fixtures. No live Swiggy connection is made. */

describe("capability discovery", () => {
  it("keeps only allowlisted read-only tools and prefers menu search", () => {
    expect(discoverCapabilities(FIXTURE_TOOLS)).toEqual({ searchTool: "search_menu", refused: [] });
  });

  it("never selects cart, order or payment tools, even if named like a search", () => {
    const tools = FIXTURE_TOOLS.filter((tool) => !tool.name.startsWith("search_"));
    expect(discoverCapabilities(tools).searchTool).toBeNull();
    expect(READ_ONLY_ALLOWLIST).not.toContain("place_food_order");
  });

  it("refuses allowlisted tools that are not annotated read-only", () => {
    const result = discoverCapabilities([
      { name: "search_menu", inputSchema: FIXTURE_TOOLS[0].inputSchema, annotations: { destructiveHint: true } },
    ]);
    expect(result).toEqual({ searchTool: null, refused: [{ name: "search_menu", reason: "not annotated as read-only" }] });
  });

  it("refuses tools whose inputs this app cannot honestly supply", () => {
    const result = discoverCapabilities([
      {
        name: "search_menu",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string" }, addressId: { type: "string" } },
          required: ["query", "addressId"],
        },
      },
      { name: "search_restaurants", inputSchema: { type: "object", properties: { lat: { type: "number" } } } },
    ]);
    expect(result.searchTool).toBeNull();
    expect(result.refused.map((entry) => entry.reason)).toEqual([
      "requires inputs this app does not collect: addressId",
      "input schema has no text query",
    ]);
  });

  it("accepts documented menu coordinates when the live schema incorrectly requires addressId", () => {
    const menu = {
      name: "get_restaurant_menu",
      inputSchema: {
        type: "object",
        properties: {
          restaurantId: { type: "string" },
          addressId: { type: "string" },
          latitude: { type: "number" },
          longitude: { type: "number" },
        },
        required: ["restaurantId", "addressId"],
      },
      annotations: { readOnlyHint: true },
    };
    expect(checkReadOnlyTool([menu], menu.name, ["restaurantId", "latitude", "longitude"], {
      addressId: ["latitude", "longitude"],
    })).toEqual({ ok: true, tool: menu });
    expect(checkReadOnlyTool([menu], menu.name, ["restaurantId", "latitude"], {
      addressId: ["latitude", "longitude"],
    })).toMatchObject({ ok: false });
  });

  it("accepts documented menu coordinates when the live schema omits them", () => {
    const menu = {
      name: "get_restaurant_menu",
      inputSchema: {
        type: "object",
        properties: {
          restaurantId: { type: "string" },
          addressId: { type: "string" },
        },
        required: ["restaurantId", "addressId"],
      },
      annotations: { readOnlyHint: true },
    };
    expect(checkReadOnlyTool([menu], menu.name, ["restaurantId", "latitude", "longitude"], {
      addressId: ["latitude", "longitude"],
    })).toEqual({ ok: true, tool: menu });
  });

  it("does not substitute coordinates for a required address when the schema declares incompatible types", () => {
    const menu = {
      name: "get_restaurant_menu",
      inputSchema: {
        type: "object",
        properties: {
          restaurantId: { type: "string" },
          addressId: { type: "string" },
          latitude: { type: "string" },
          longitude: { type: "number" },
        },
        required: ["restaurantId", "addressId"],
      },
      annotations: { readOnlyHint: true },
    };
    expect(checkReadOnlyTool([menu], menu.name, ["restaurantId", "latitude", "longitude"], {
      addressId: ["latitude", "longitude"],
    })).toMatchObject({ ok: false });
  });
});

describe("searchListings", () => {
  it("calls only the discovered tool with the query, and validates the payload", async () => {
    const session = new MockMcpSession();
    const listings = await searchListings(session, "paneer");
    expect(session.calls).toEqual([{ name: "search_menu", args: { query: "paneer" } }]);
    expect(listings).toEqual([
      { name: "Paneer Butter Masala", restaurantName: "Fixture Kitchen", pricePaise: 18900, url: "https://www.swiggy.com/fixture" },
      // Non-Swiggy links are dropped.
      { name: "Masala Dosa", restaurantName: "Fixture Tiffins", pricePaise: 9900, url: null },
    ]);
  });

  it("truncates long queries", async () => {
    const session = new MockMcpSession();
    await searchListings(session, "x".repeat(500));
    expect((session.calls[0].args.query as string).length).toBe(200);
  });

  it.each([
    ["an unexpected payload", new MockMcpSession({ kind: "ok", payload: { message: "hi" } }), "invalid_response"],
    ["listings without names", new MockMcpSession({ kind: "ok", payload: [{ price: 10 }] }), "invalid_response"],
    ["a tool-level error", new MockMcpSession({ kind: "tool_error" }), "server"],
    ["no usable search tool", new MockMcpSession({ kind: "ok", tools: [] }), "unavailable"],
    ["an expired token", new MockMcpSession({ kind: "throw", error: new ProviderError("unauthorized", 401) }), "unauthorized"],
    ["a timeout", new MockMcpSession({ kind: "throw", error: new ProviderError("timeout") }), "timeout"],
  ])("fails safely on %s", async (_label, session, kind) => {
    await expect(searchListings(session, "biryani")).rejects.toMatchObject({ kind });
  });
});

describe("checkReadOnlyTool", () => {
  const coords = { type: "object", properties: { query: { type: "string" }, latitude: {}, longitude: {} }, required: ["query", "latitude", "longitude"] };

  it("allows a read-only tool whose required inputs are a subset of what is sent", () => {
    const tools = [{ name: "search_restaurants", inputSchema: coords, annotations: { readOnlyHint: true } }];
    expect(checkReadOnlyTool(tools, "search_restaurants", ["query", "latitude", "longitude", "offset"]).ok).toBe(true);
    expect(checkReadOnlyTool(tools, "search_restaurants", ["query"])).toEqual({
      ok: false,
      reason: "requires inputs this app does not collect: latitude, longitude",
    });
  });

  it("includes the restaurant menu read and nothing that writes", () => {
    expect(READ_ONLY_ALLOWLIST).toContain("get_restaurant_menu");
    for (const name of ["place_food_order", "update_food_cart", "get_addresses", "apply_coupon"]) {
      expect(READ_ONLY_ALLOWLIST as readonly string[]).not.toContain(name);
    }
  });

  it("refuses destructive and non-allowlisted tools even when the server lists them as read-only", () => {
    const tools = [
      ...FIXTURE_TOOLS,
      { name: "get_addresses", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
      { name: "get_restaurant_menu", inputSchema: { type: "object" }, annotations: { destructiveHint: true } },
    ];
    expect(checkReadOnlyTool(tools, "place_food_order", ["query"])).toEqual({ ok: false, reason: "not on the read-only allowlist" });
    expect(checkReadOnlyTool(tools, "update_food_cart", [])).toEqual({ ok: false, reason: "not on the read-only allowlist" });
    expect(checkReadOnlyTool(tools, "get_addresses", [])).toEqual({ ok: false, reason: "not on the read-only allowlist" });
    expect(checkReadOnlyTool(tools, "get_restaurant_menu", [])).toEqual({ ok: false, reason: "not annotated as read-only" });
    expect(checkReadOnlyTool([], "search_menu", ["query"])).toEqual({ ok: false, reason: "not offered by this server" });
  });
});

describe("getSwiggyMcpUrl", () => {
  it("defaults to the production Food server and needs no shared token", () => {
    expect(getSwiggyMcpUrl({})?.href).toBe("https://mcp.swiggy.com/food");
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_TOKEN: "ignored" })?.href).toBe("https://mcp.swiggy.com/food");
  });

  it("accepts only Swiggy MCP hosts over HTTPS, or a local server", () => {
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "https://mcp-staging.swiggy.com/food" })?.href).toBe("https://mcp-staging.swiggy.com/food");
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "http://localhost:8787/mcp" })).not.toBeNull();
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "http://mcp.swiggy.com/food" })).toBeNull();
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "https://evil.example/mcp" })).toBeNull();
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "https://mcp.swiggy.com.evil.example/" })).toBeNull();
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "https://user:pw@mcp.swiggy.com/food" })).toBeNull();
    expect(getSwiggyMcpUrl({ SWIGGY_MCP_URL: "not a url" })).toBeNull();
  });
});

describe("MCP errors", () => {
  it("parses Retry-After as seconds or an HTTP date, bounded", () => {
    expect(parseRetryAfter("12")).toBe(12);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter("999999")).toBe(3600);
    const now = Date.parse("2026-12-22T10:00:00Z");
    expect(parseRetryAfter("Tue, 22 Dec 2026 10:00:30 GMT", now)).toBe(30);
  });

  it("carries the HTTP status and retry hint", () => {
    const error = new McpProviderError("rate_limited", 429, 7);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ kind: "rate_limited", status: 429, retryAfterSeconds: 7, retryable: true });
  });
});
