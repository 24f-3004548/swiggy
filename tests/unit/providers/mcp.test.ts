import { describe, expect, it } from "vitest";
import { ProviderError } from "../../../src/lib/food-guide/provider";
import { getMcpConfig } from "../../../src/lib/mcp/client";
import { FIXTURE_TOOLS, MockMcpSession } from "../../../src/lib/mcp/mock-adapter";
import { discoverCapabilities, READ_ONLY_ALLOWLIST, searchListings } from "../../../src/lib/mcp/swiggy-adapter";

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

describe("getMcpConfig", () => {
  it("needs both settings", () => {
    expect(getMcpConfig({})).toBeNull();
    expect(getMcpConfig({ SWIGGY_MCP_URL: "https://mcp.swiggy.com/food" })).toBeNull();
    expect(getMcpConfig({ SWIGGY_MCP_TOKEN: "token" })).toBeNull();
  });

  it("accepts only the Swiggy MCP host over HTTPS, or a local server", () => {
    const token = { SWIGGY_MCP_TOKEN: "token" };
    expect(getMcpConfig({ ...token, SWIGGY_MCP_URL: "https://mcp.swiggy.com/food" })?.url.href).toBe("https://mcp.swiggy.com/food");
    expect(getMcpConfig({ ...token, SWIGGY_MCP_URL: "http://localhost:8787/mcp" })).not.toBeNull();
    expect(getMcpConfig({ ...token, SWIGGY_MCP_URL: "http://mcp.swiggy.com/food" })).toBeNull();
    expect(getMcpConfig({ ...token, SWIGGY_MCP_URL: "https://evil.example/mcp" })).toBeNull();
    expect(getMcpConfig({ ...token, SWIGGY_MCP_URL: "https://mcp.swiggy.com.evil.example/" })).toBeNull();
    expect(getMcpConfig({ ...token, SWIGGY_MCP_URL: "not a url" })).toBeNull();
  });
});
