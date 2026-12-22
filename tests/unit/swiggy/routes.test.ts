import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { sealTokens } from "../../../src/lib/swiggy/crypto";
import { clearMetadataCache } from "../../../src/lib/swiggy/oauth";
import {
  ACCESS,
  KEY,
  KEY_B64,
  NEW_ACCESS,
  REFRESH,
  SECRETS,
  ScriptedSession,
  envelope,
  fakeSupabase,
  mockSwiggyFetch,
  tokenReply,
  type Row,
} from "./helpers";

/** Swiggy route contracts with a fake Supabase client, mocked OAuth fetch and a scripted MCP session. */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
const openSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mcp/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/lib/mcp/client")>()),
  connectMcpWithToken: openSession,
}));

import { GET as callbackRoute } from "../../../src/app/api/swiggy/callback/route";
import { POST as connectRoute } from "../../../src/app/api/swiggy/connect/route";
import { DELETE as disconnectRoute } from "../../../src/app/api/swiggy/connection/route";
import { GET as dishesRoute } from "../../../src/app/api/swiggy/dishes/route";
import { GET as menuRoute } from "../../../src/app/api/swiggy/restaurants/[id]/menu/route";
import { GET as restaurantsRoute } from "../../../src/app/api/swiggy/restaurants/route";
import { GET as statusRoute } from "../../../src/app/api/swiggy/status/route";

const ORIGIN = "http://localhost:3000";

function request(path: string, init: { method?: string; body?: unknown; origin?: string; cookie?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (init.origin) headers.set("origin", init.origin);
  if (init.cookie) headers.set("cookie", init.cookie);
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function connectedRow(overrides: Partial<Row> = {}): Row {
  return {
    tokenCiphertext: sealTokens(KEY, { accessToken: ACCESS, refreshToken: REFRESH }),
    accessExpiresAt: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
    refreshExpiresAt: null,
    scope: "mcp:tools",
    clientId: "client-1",
    connectedAt: new Date().toISOString(),
    version: 1,
    ...overrides,
  };
}

let logs: MockInstance[] = [];
const bodies: string[] = [];

async function read(response: Response) {
  const text = await response.text();
  bodies.push(text);
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

beforeEach(() => {
  clearMetadataCache();
  createClient.mockReset();
  openSession.mockReset();
  bodies.length = 0;
  vi.stubEnv("SWIGGY_TOKEN_KEY", KEY_B64);
  vi.stubEnv("SWIGGY_MCP_URL", "");
  vi.stubEnv("SWIGGY_CLIENT_ID", "");
  vi.stubEnv("QUAD_PUBLIC_ORIGIN", "");
  logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
});

afterEach(() => {
  // No token may ever reach a response body or the console.
  const printed = JSON.stringify(logs.map((spy) => spy.mock.calls));
  for (const secret of SECRETS) {
    expect(printed).not.toContain(secret);
    for (const body of bodies) expect(body).not.toContain(secret);
  }
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("access", () => {
  const listing = () => restaurantsRoute(request("/api/swiggy/restaurants?campusId=tiss-main&query=dosa"));

  it("returns 503 without Supabase and 401 when signed out", async () => {
    createClient.mockResolvedValue(null);
    expect((await read(await statusRoute())).status).toBe(503);
    expect((await read(await listing())).status).toBe(503);
    createClient.mockResolvedValue(fakeSupabase({ user: false }).client);
    expect((await read(await statusRoute())).status).toBe(401);
    expect((await read(await listing())).body.error.code).toBe("unauthenticated");
  });

  it("returns 409 when the student has not connected Swiggy", async () => {
    createClient.mockResolvedValue(fakeSupabase().client);
    expect(await read(await listing())).toMatchObject({ status: 409, body: { error: { code: "swiggy_not_connected" } } });
    expect(openSession).not.toHaveBeenCalled();
  });

  it("returns 503 swiggy_unavailable and an unavailable status without a token key", async () => {
    vi.stubEnv("SWIGGY_TOKEN_KEY", "");
    createClient.mockResolvedValue(fakeSupabase({ row: connectedRow() }).client);
    expect(await read(await listing())).toMatchObject({ status: 503, body: { error: { code: "swiggy_unavailable" } } });
    expect(await read(await statusRoute())).toMatchObject({
      status: 200,
      body: { state: "unavailable", reason: "SWIGGY_TOKEN_KEY is not configured", guestDiscovery: false },
    });
  });

  it("rejects cross-origin connect and disconnect", async () => {
    createClient.mockResolvedValue(fakeSupabase().client);
    const connect = await connectRoute(request("/api/swiggy/connect", { method: "POST", body: {}, origin: "https://evil.example" }));
    expect((await read(connect)).status).toBe(403);
    const disconnect = await disconnectRoute(request("/api/swiggy/connection", { method: "DELETE", origin: "https://evil.example" }));
    expect((await read(disconnect)).status).toBe(403);
  });
});

describe("listing routes", () => {
  it("validates campus, query, offset and page", async () => {
    createClient.mockResolvedValue(fakeSupabase({ row: connectedRow() }).client);
    const cases: [string, number, string][] = [
      ["/api/swiggy/restaurants?campusId=quad-demo&query=dosa", 422, "location_unavailable"],
      ["/api/swiggy/restaurants?campusId=atlantis&query=dosa", 422, "location_unavailable"],
      ["/api/swiggy/restaurants?query=dosa", 400, "invalid_request"],
      ["/api/swiggy/restaurants?campusId=tiss-main&query=%20%20", 400, "invalid_request"],
      [`/api/swiggy/restaurants?campusId=tiss-main&query=${"a".repeat(81)}`, 400, "invalid_request"],
      ["/api/swiggy/restaurants?campusId=tiss-main&query=a&offset=%3Cscript%3E", 400, "invalid_request"],
      ["/api/swiggy/dishes?campusId=tiss-main&query=a&veg=maybe", 400, "invalid_request"],
    ];
    for (const [path, status, code] of cases) {
      const route = path.startsWith("/api/swiggy/dishes") ? dishesRoute : restaurantsRoute;
      expect(await read(await route(request(path)))).toMatchObject({ status, body: { error: { code } } });
    }
    const menu = await menuRoute(request("/api/swiggy/restaurants/r1/menu?campusId=tiss-main&page=0"), {
      params: Promise.resolve({ id: "r1" }),
    });
    expect((await read(menu)).status).toBe(400);
    expect(openSession).not.toHaveBeenCalled();
  });

  it("returns attributed live restaurants for a connected student", async () => {
    createClient.mockResolvedValue(fakeSupabase({ row: connectedRow() }).client);
    const session = new ScriptedSession(() => envelope({ restaurants: [{ id: "r1", name: "Real Place", availabilityStatus: "OPEN" }] }));
    openSession.mockResolvedValue(session);
    const { status, body } = await read(await restaurantsRoute(request("/api/swiggy/restaurants?campusId=tiss-new&query=%20dosa%20")));
    expect(status).toBe(200);
    expect(body).toMatchObject({
      attribution: "Powered by Swiggy",
      source: "swiggy_live",
      query: "dosa",
      location: { campusId: "tiss-new", verification: "single_source", precision: "campus" },
      restaurants: [{ providerId: "r1", name: "Real Place", availability: "open" }],
    });
    expect(openSession.mock.calls[0][1]).toBe(ACCESS);
    expect(session.calls[0].args).toMatchObject({ latitude: 19.0407254, longitude: 72.9128227 });
  });

  it("returns dishes and menus", async () => {
    createClient.mockResolvedValue(fakeSupabase({ row: connectedRow() }).client);
    openSession.mockImplementation(async () =>
      new ScriptedSession((name) =>
        name === "search_menu"
          ? envelope({ items: [{ name: "Veg Roll", price: 99, inStock: 1 }] })
          : envelope({ restaurant: { id: "r1", name: "Real Place" }, categories: [], page: 1, hasMore: false }),
      ),
    );
    const dishes = await read(await dishesRoute(request("/api/swiggy/dishes?campusId=tiss-main&query=roll&veg=true")));
    expect(dishes.body.dishes[0]).toMatchObject({ name: "Veg Roll", price: { amount: 99, unit: "as_reported" }, inStock: true });
    const menu = await read(
      await menuRoute(request("/api/swiggy/restaurants/r1/menu?campusId=tiss-main"), { params: Promise.resolve({ id: "r1" }) }),
    );
    expect(menu).toMatchObject({ status: 200, body: { attribution: "Powered by Swiggy", restaurant: { providerId: "r1" }, page: 1 } });
  });

  it("surfaces Swiggy rate limits as 429 with retryAfterSeconds", async () => {
    const { McpProviderError } = await import("../../../src/lib/mcp/client");
    createClient.mockResolvedValue(fakeSupabase({ row: connectedRow() }).client);
    openSession.mockResolvedValue(
      new ScriptedSession(() => {
        throw new McpProviderError("rate_limited", 429, 9);
      }),
    );
    const response = await restaurantsRoute(request("/api/swiggy/restaurants?campusId=tiss-main&query=dosa"));
    expect(response.headers.get("retry-after")).toBe("9");
    expect(await read(response)).toMatchObject({ status: 429, body: { error: { code: "rate_limited", retryAfterSeconds: 9 } } });
  });

  it("refreshes once on 401, then reports 409 swiggy_expired", async () => {
    const { McpProviderError } = await import("../../../src/lib/mcp/client");
    mockSwiggyFetch({ token: tokenReply() });
    const fake = fakeSupabase({ row: connectedRow() });
    createClient.mockResolvedValue(fake.client);
    openSession.mockImplementation(async () =>
      new ScriptedSession(() => {
        throw new McpProviderError("unauthorized", 401);
      }),
    );
    const result = await read(await restaurantsRoute(request("/api/swiggy/restaurants?campusId=tiss-main&query=dosa")));
    expect(result).toMatchObject({ status: 409, body: { error: { code: "swiggy_expired" } } });
    expect(openSession.mock.calls.map((call) => call[1])).toEqual([ACCESS, NEW_ACCESS]);
    expect(fake.db.row).toBeNull();
  });
});

describe("connect and callback", () => {
  async function connect(fake = fakeSupabase(), body: unknown = { returnTo: "/discover?tab=live" }) {
    createClient.mockResolvedValue(fake.client);
    const response = await connectRoute(request("/api/swiggy/connect", { method: "POST", body, origin: ORIGIN }));
    const setCookie = response.headers.get("set-cookie") ?? "";
    return { response: await read(response), setCookie, cookie: setCookie.split(";")[0] };
  }

  it("returns a Swiggy authorize URL with every required parameter and a sealed state cookie", async () => {
    const { calls } = mockSwiggyFetch({ register: { status: 201, body: { client_id: "dcr-1" } } });
    const { response, setCookie } = await connect();
    expect(response.status).toBe(200);
    expect(Object.keys(response.body)).toEqual(["authorizeUrl"]);
    const url = new URL(response.body.authorizeUrl);
    expect(url.origin + url.pathname).toBe("https://mcp.swiggy.com/auth/authorize");
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      response_type: "code",
      client_id: "dcr-1",
      redirect_uri: "http://localhost:3000/api/swiggy/callback",
      code_challenge_method: "S256",
      scope: "mcp:tools",
    });
    expect(params.code_challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(params.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(setCookie).toMatch(/^quad_swiggy_oauth=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\/api\/swiggy/);
    expect(setCookie).toMatch(/Max-Age=600/);
    expect(setCookie).not.toContain(params.state);
    expect(calls.filter((call) => call.url.endsWith("/auth/register"))).toHaveLength(1);
  });

  it("rejects unsafe return paths", async () => {
    mockSwiggyFetch();
    for (const returnTo of ["//evil.example", "https://evil.example/x", "discover"]) {
      const { response } = await connect(fakeSupabase({ client: "c" }), { returnTo });
      expect(response).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    }
  });

  it("stores encrypted tokens and redirects back on success, once", async () => {
    const { calls } = mockSwiggyFetch({ token: tokenReply(ACCESS, REFRESH) });
    const fake = fakeSupabase({ client: "c1" });
    const { response, cookie } = await connect(fake);
    const state = new URL(response.body.authorizeUrl).searchParams.get("state")!;
    const challenge = new URL(response.body.authorizeUrl).searchParams.get("code_challenge")!;

    const callback = await callbackRoute(request(`/api/swiggy/callback?code=abc&state=${state}`, { cookie }));
    expect(callback.status).toBe(303);
    expect(callback.headers.get("location")).toBe("http://localhost:3000/discover?tab=live&swiggy=connected");
    expect(callback.headers.get("set-cookie")).toMatch(/quad_swiggy_oauth=;.*Max-Age=0/i);
    const exchange = calls.find((call) => call.url.endsWith("/auth/token"))!;
    expect(exchange.body).toMatchObject({ grant_type: "authorization_code", code: "abc", client_id: "c1", redirect_uri: "http://localhost:3000/api/swiggy/callback" });
    const { createHash } = await import("node:crypto");
    expect(createHash("sha256").update(exchange.body!.code_verifier as string).digest("base64url")).toBe(challenge);
    expect(fake.db.row?.tokenCiphertext).not.toContain(ACCESS);
    expect(fake.db.row?.clientId).toBe("c1");

    // Replaying the same cookie and state fails.
    const replay = await callbackRoute(request(`/api/swiggy/callback?code=abc&state=${state}`, { cookie }));
    expect(replay.headers.get("location")).toBe("http://localhost:3000/discover?tab=live&swiggy=error");
    expect(calls.filter((call) => call.url.endsWith("/auth/token"))).toHaveLength(1);

    const status = await read(await statusRoute());
    expect(status.body).toMatchObject({ state: "connected", guestDiscovery: false, attribution: "Powered by Swiggy" });
  });

  it("redirects with denied or error and never echoes provider text", async () => {
    mockSwiggyFetch();
    const first = await connect(fakeSupabase({ client: "c1" }));
    const state = new URL(first.response.body.authorizeUrl).searchParams.get("state")!;
    const denied = await callbackRoute(
      request(`/api/swiggy/callback?error=access_denied&error_description=User%20said%20no&state=${state}`, { cookie: first.cookie }),
    );
    expect(denied.headers.get("location")).toBe("http://localhost:3000/discover?tab=live&swiggy=denied");

    const second = await connect(fakeSupabase({ client: "c1" }));
    const wrongState = await callbackRoute(request("/api/swiggy/callback?code=abc&state=forged", { cookie: second.cookie }));
    expect(wrongState.headers.get("location")).toBe("http://localhost:3000/discover?tab=live&swiggy=error");

    const third = await connect(fakeSupabase({ client: "c1" }));
    const state3 = new URL(third.response.body.authorizeUrl).searchParams.get("state")!;
    const serverError = await callbackRoute(
      request(`/api/swiggy/callback?error=server_error&error_description=%3Cb%3Eoops%3C%2Fb%3E&state=${state3}`, { cookie: third.cookie }),
    );
    expect(serverError.headers.get("location")).toBe("http://localhost:3000/discover?tab=live&swiggy=error");

    const noCookie = await callbackRoute(request("/api/swiggy/callback?code=abc&state=x"));
    expect(noCookie.headers.get("location")).toBe("http://localhost:3000/discover?swiggy=error");
  });

  it("rejects a callback for a different signed-in Quad user", async () => {
    mockSwiggyFetch({ token: tokenReply() });
    const { response, cookie } = await connect(fakeSupabase({ client: "c1" }));
    const state = new URL(response.body.authorizeUrl).searchParams.get("state")!;
    const other = fakeSupabase();
    other.client.auth.getUser = vi.fn(async () => ({ data: { user: { id: "b0000000-0000-4000-8000-00000000000b" } }, error: null })) as never;
    createClient.mockResolvedValue(other.client);
    const callback = await callbackRoute(request(`/api/swiggy/callback?code=abc&state=${state}`, { cookie }));
    expect(callback.headers.get("location")).toContain("swiggy=error");
    expect(other.db.row).toBeNull();
  });

  it("reports an error when the code exchange fails", async () => {
    mockSwiggyFetch({ token: { status: 400, body: { error: "invalid_grant", error_description: "secret detail" } } });
    const fake = fakeSupabase({ client: "c1" });
    const { response, cookie } = await connect(fake);
    const state = new URL(response.body.authorizeUrl).searchParams.get("state")!;
    const callback = await callbackRoute(request(`/api/swiggy/callback?code=abc&state=${state}`, { cookie }));
    expect(callback.headers.get("location")).toContain("swiggy=error");
    expect(callback.headers.get("location")).not.toContain("secret");
    expect(fake.db.row).toBeNull();
  });
});

describe("disconnect", () => {
  it("signs out at Swiggy best-effort and deletes the connection", async () => {
    const { calls } = mockSwiggyFetch({ logout: { status: 503 } });
    const fake = fakeSupabase({ row: connectedRow() });
    createClient.mockResolvedValue(fake.client);
    const result = await read(await disconnectRoute(request("/api/swiggy/connection", { method: "DELETE", origin: ORIGIN })));
    expect(result).toMatchObject({ status: 200, body: { state: "disconnected", expiresAt: null } });
    expect(fake.db.row).toBeNull();
    expect(calls.find((call) => call.url.endsWith("/auth/logout"))?.headers.Authorization).toBe(`Bearer ${ACCESS}`);
  });
});
