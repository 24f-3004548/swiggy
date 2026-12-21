/**
 * Controlled MCP fixtures for tests. Mirrors the shape of Swiggy's published
 * food tools (read and destructive) so allowlisting and validation are
 * exercised without a live connection. Never used to answer real users.
 */
import { ProviderError } from "@/lib/food-guide/provider";
import type { McpCallResult, McpSession, McpToolDefinition } from "./types";

const queryOnly = { type: "object", properties: { query: { type: "string" } }, required: ["query"] };

export const FIXTURE_TOOLS: McpToolDefinition[] = [
  { name: "search_menu", inputSchema: queryOnly, annotations: { readOnlyHint: true } },
  { name: "search_restaurants", inputSchema: queryOnly, annotations: { readOnlyHint: true } },
  {
    name: "update_food_cart",
    inputSchema: { type: "object", properties: { items: { type: "array" } } },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  {
    name: "place_food_order",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
    annotations: { destructiveHint: true },
  },
];

export const FIXTURE_LISTINGS = {
  items: [
    { name: "Paneer Butter Masala", restaurantName: "Fixture Kitchen", price: 189, url: "https://www.swiggy.com/fixture" },
    { name: "Masala Dosa", restaurant: { name: "Fixture Tiffins" }, price: 99, url: "https://evil.example/phish" },
  ],
};

export type MockBehavior =
  | { kind: "ok"; payload?: unknown; tools?: McpToolDefinition[] }
  | { kind: "throw"; error: ProviderError }
  | { kind: "tool_error" };

export class MockMcpSession implements McpSession {
  readonly calls: { name: string; args: Record<string, unknown> }[] = [];
  closed = false;

  constructor(private readonly behavior: MockBehavior = { kind: "ok" }) {}

  async listTools(): Promise<McpToolDefinition[]> {
    if (this.behavior.kind === "throw") throw this.behavior.error;
    return this.behavior.kind === "ok" && this.behavior.tools ? this.behavior.tools : FIXTURE_TOOLS;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    this.calls.push({ name, args });
    if (this.behavior.kind === "throw") throw this.behavior.error;
    if (this.behavior.kind === "tool_error") return { isError: true, content: [{ type: "text", text: "boom" }] };
    const payload = this.behavior.payload ?? FIXTURE_LISTINGS;
    return { content: [{ type: "text", text: JSON.stringify(payload) }] };
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}
