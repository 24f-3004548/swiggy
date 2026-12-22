/**
 * Shared fixtures for Swiggy tests: an in-memory stand-in for the Swiggy RPCs
 * (with the same optimistic version guard), a fetch mock for Swiggy's OAuth
 * endpoints and a scriptable MCP session. Nothing here touches the network.
 */
import { randomBytes } from "node:crypto";
import { vi } from "vitest";
import type { McpCallResult, McpSession, McpToolDefinition } from "../../../src/lib/mcp/types";
import type { QuadSupabaseClient } from "../../../src/lib/supabase/server";

export const USER_ID = "a0000000-0000-4000-8000-00000000000a";
export const KEY_B64 = randomBytes(32).toString("base64");
export const KEY = Buffer.from(KEY_B64, "base64");
export const ENV = { SWIGGY_TOKEN_KEY: KEY_B64 };

export const ACCESS = "acc_SECRET_access_token_value";
export const REFRESH = "ref_SECRET_refresh_token_value";
export const NEW_ACCESS = "acc_SECRET_rotated_access";
export const NEW_REFRESH = "ref_SECRET_rotated_refresh";
export const SECRETS = [ACCESS, REFRESH, NEW_ACCESS, NEW_REFRESH];

export type Row = {
  tokenCiphertext: string;
  accessExpiresAt: string;
  refreshExpiresAt: string | null;
  scope: string;
  clientId: string;
  connectedAt: string;
  version: number;
};

export function fakeSupabase(options: { user?: boolean; row?: Row | null; client?: string | null } = {}) {
  const db = {
    row: options.row ?? null,
    clients: new Map<string, string>(options.client ? [["*", options.client]] : []),
    /** Simulates another request saving first. */
    bumpBeforeSave: false,
  };
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    switch (fn) {
      case "swiggy_get_connection":
        return { data: db.row ? { ...db.row } : null, error: null };
      case "swiggy_delete_connection":
        db.row = null;
        return { data: null, error: null };
      case "swiggy_save_connection": {
        if (db.bumpBeforeSave && db.row) db.row = { ...db.row, version: db.row.version + 1 };
        const expected = args.p_expected_version as number | null;
        if (expected !== null && (!db.row || db.row.version !== expected)) {
          return { data: null, error: { code: "QA409", message: "The Swiggy connection changed. Try again." } };
        }
        db.row = {
          tokenCiphertext: args.p_token_ciphertext as string,
          accessExpiresAt: args.p_access_expires_at as string,
          refreshExpiresAt: args.p_refresh_expires_at as string | null,
          scope: (args.p_scope as string) ?? "mcp:tools",
          clientId: expected === null ? (args.p_client_id as string) : db.row!.clientId,
          connectedAt: "2026-12-22T00:00:00.000Z",
          version: (db.row?.version ?? 0) + 1,
        };
        return { data: db.row.version, error: null };
      }
      case "swiggy_client_for":
        return { data: db.clients.get(args.p_redirect_uri as string) ?? db.clients.get("*") ?? null, error: null };
      case "swiggy_save_client": {
        const uri = args.p_redirect_uri as string;
        if (!db.clients.has(uri)) db.clients.set(uri, args.p_client_id as string);
        return { data: db.clients.get(uri), error: null };
      }
      default:
        return { data: null, error: { code: "42883", message: "unknown function" } };
    }
  });
  const client = {
    auth: {
      getUser: vi.fn(async () =>
        options.user === false
          ? { data: { user: null }, error: { message: "no session" } }
          : { data: { user: { id: USER_ID } }, error: null },
      ),
    },
    rpc,
  };
  return { client, supabase: client as unknown as QuadSupabaseClient, db, rpc };
}

export const METADATA = {
  issuer: "https://mcp.swiggy.com",
  authorization_endpoint: "https://mcp.swiggy.com/auth/authorize",
  token_endpoint: "https://mcp.swiggy.com/auth/token",
  registration_endpoint: "https://mcp.swiggy.com/auth/register",
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
  scopes_supported: ["mcp:tools", "mcp:resources", "mcp:prompts"],
};

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };
export type FetchCall = { url: string; method: string; body: Record<string, unknown> | null; headers: Record<string, string> };

/** Mocks global fetch for Swiggy's OAuth endpoints. Unknown URLs fail the test. */
export function mockSwiggyFetch(routes: Partial<Record<"metadata" | "register" | "token" | "logout", Reply | Reply[]>> = {}) {
  const calls: FetchCall[] = [];
  const queues = new Map<string, Reply[]>();
  for (const [name, reply] of Object.entries(routes)) queues.set(name, Array.isArray(reply) ? [...reply] : [reply!]);
  const endpoint: Record<string, string> = {
    "https://mcp.swiggy.com/.well-known/oauth-authorization-server": "metadata",
    "https://mcp.swiggy.com/auth/register": "register",
    "https://mcp.swiggy.com/auth/token": "token",
    "https://mcp.swiggy.com/auth/logout": "logout",
  };
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const name = endpoint[url];
    if (!name) throw new Error(`unexpected fetch ${url}`);
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      headers: { ...(init?.headers as Record<string, string>) },
    });
    const queue = queues.get(name);
    const reply: Reply =
      queue && queue.length > 1 ? queue.shift()! : (queue?.[0] ?? (name === "metadata" ? { body: METADATA } : { status: 500, body: {} }));
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json", ...reply.headers },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

export const tokenReply = (access = NEW_ACCESS, refresh = NEW_REFRESH): Reply => ({
  body: { access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 432000, scope: "mcp:tools" },
});

const coords = { type: "object", properties: { query: { type: "string" }, latitude: { type: "number" }, longitude: { type: "number" }, offset: { type: "number" } }, required: ["query", "latitude", "longitude"] };

export const SWIGGY_TOOLS: McpToolDefinition[] = [
  { name: "search_restaurants", inputSchema: coords, annotations: { readOnlyHint: true } },
  { name: "search_menu", inputSchema: { ...coords, properties: { ...coords.properties, vegFilter: { type: "number" } } }, annotations: { readOnlyHint: true } },
  {
    name: "get_restaurant_menu",
    inputSchema: { type: "object", properties: { restaurantId: { type: "string" }, latitude: {}, longitude: {}, page: {}, pageSize: {} }, required: ["restaurantId", "latitude", "longitude"] },
    annotations: { readOnlyHint: true },
  },
  { name: "get_addresses", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "update_food_cart", inputSchema: { type: "object", properties: {} }, annotations: { destructiveHint: true } },
  { name: "place_food_order", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
];

export const envelope = (data: unknown, success = true): McpCallResult => ({
  structuredContent: { success, data, message: success ? "ok" : "failed" },
});

export class ScriptedSession implements McpSession {
  readonly calls: { name: string; args: Record<string, unknown> }[] = [];
  closed = false;

  constructor(
    private readonly reply: (name: string, args: Record<string, unknown>) => McpCallResult | Promise<McpCallResult>,
    private readonly tools: McpToolDefinition[] = SWIGGY_TOOLS,
  ) {}

  async listTools() {
    return this.tools;
  }

  async callTool(name: string, args: Record<string, unknown>) {
    this.calls.push({ name, args });
    return this.reply(name, args);
  }

  async close() {
    this.closed = true;
  }
}
