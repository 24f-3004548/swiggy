import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthorizeUrl,
  challengeFor,
  clearMetadataCache,
  createPkce,
  createState,
  ensureClient,
  exchangeCode,
  fetchServerMetadata,
  logout,
  publicOrigin,
  redirectUriFor,
  refreshTokens,
  safeReturnTo,
} from "../../../src/lib/swiggy/oauth";
import { ACCESS, METADATA, NEW_ACCESS, NEW_REFRESH, REFRESH, fakeSupabase, mockSwiggyFetch, tokenReply } from "./helpers";

beforeEach(() => clearMetadataCache());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PKCE", () => {
  it("matches the RFC 7636 Appendix B S256 test vector", () => {
    expect(challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("uses a 32-byte random verifier and base64url throughout", () => {
    const one = createPkce();
    const two = createPkce();
    expect(one.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(one.challenge).toBe(challengeFor(one.verifier));
    expect(one.verifier).not.toBe(two.verifier);
    expect(createState()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe("redirect URI and return path", () => {
  const req = (url: string, host?: string) => new Request(url, { headers: host ? { host } : {} });

  it("uses QUAD_PUBLIC_ORIGIN when set, else the request origin", () => {
    expect(publicOrigin(req("http://internal:3000/api/swiggy/connect"), { QUAD_PUBLIC_ORIGIN: "https://quad.example/" })).toBe(
      "https://quad.example",
    );
    expect(publicOrigin(req("https://quad.example/api/swiggy/connect"), {})).toBe("https://quad.example");
    expect(publicOrigin(req("http://localhost:3000/x"), {})).toBe("http://localhost:3000");
    expect(publicOrigin(req("http://localhost:3000/x", "127.0.0.1:3000"), {})).toBe("http://127.0.0.1:3000");
    expect(redirectUriFor("https://quad.example")).toBe("https://quad.example/api/swiggy/callback");
  });

  it("requires HTTPS except on localhost", () => {
    expect(() => publicOrigin(req("http://quad.example/x"), {})).toThrow(expect.objectContaining({ code: "swiggy_unavailable" }));
    expect(() => publicOrigin(req("http://x/"), { QUAD_PUBLIC_ORIGIN: "http://10.0.0.5:3000" })).toThrow(
      expect.objectContaining({ code: "swiggy_unavailable" }),
    );
    expect(() => publicOrigin(req("http://x/"), { QUAD_PUBLIC_ORIGIN: "ftp://quad.example" })).toThrow();
    expect(publicOrigin(req("http://x/"), { QUAD_PUBLIC_ORIGIN: "http://127.0.0.1:4000" })).toBe("http://127.0.0.1:4000");
  });

  it("accepts only same-origin paths", () => {
    const origin = "https://quad.example";
    expect(safeReturnTo("/discover?tab=live", origin)).toBe("/discover?tab=live");
    for (const bad of ["//evil.example/x", "https://evil.example/", "discover", "/\\evil.example", "/x\nSet-Cookie:", "", 5]) {
      expect(safeReturnTo(bad, origin)).toBeNull();
    }
  });
});

describe("metadata discovery", () => {
  it("validates and caches the authorization server metadata", async () => {
    const { fetchMock } = mockSwiggyFetch();
    const metadata = await fetchServerMetadata({});
    expect(metadata).toEqual({
      authorizationEndpoint: "https://mcp.swiggy.com/auth/authorize",
      tokenEndpoint: "https://mcp.swiggy.com/auth/token",
      registrationEndpoint: "https://mcp.swiggy.com/auth/register",
      logoutEndpoint: "https://mcp.swiggy.com/auth/logout",
    });
    await fetchServerMetadata({});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });

  it.each([
    ["no S256", { ...METADATA, code_challenge_methods_supported: ["plain"] }],
    ["a foreign token endpoint", { ...METADATA, token_endpoint: "https://evil.example/token" }],
    ["an HTTP endpoint", { ...METADATA, authorization_endpoint: "http://mcp.swiggy.com/auth/authorize" }],
    ["a foreign registration endpoint", { ...METADATA, registration_endpoint: "https://mcp.swiggy.com.evil.example/r" }],
    ["a malformed document", { hello: "world" }],
  ])("rejects metadata with %s", async (_label, body) => {
    mockSwiggyFetch({ metadata: { body } });
    await expect(fetchServerMetadata({})).rejects.toMatchObject({ kind: "unavailable" });
  });
});

describe("client registration", () => {
  const redirectUri = "http://localhost:3000/api/swiggy/callback";

  it("registers once when no client is cached, then reuses it", async () => {
    const { calls } = mockSwiggyFetch({ register: { status: 201, body: { client_id: "dcr-client-1" } } });
    const { supabase } = fakeSupabase();
    const metadata = await fetchServerMetadata({});
    expect(await ensureClient(supabase, metadata, redirectUri, {})).toBe("dcr-client-1");
    expect(await ensureClient(supabase, metadata, redirectUri, {})).toBe("dcr-client-1");
    const registrations = calls.filter((call) => call.url.endsWith("/auth/register"));
    expect(registrations).toHaveLength(1);
    expect(registrations[0].body).toEqual({
      client_name: "Swiggy Quad",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp:tools",
    });
  });

  it("does not register when a client is cached or SWIGGY_CLIENT_ID is set", async () => {
    const { calls } = mockSwiggyFetch();
    const metadata = await fetchServerMetadata({});
    expect(await ensureClient(fakeSupabase({ client: "cached" }).supabase, metadata, redirectUri, {})).toBe("cached");
    const { supabase, rpc } = fakeSupabase();
    expect(await ensureClient(supabase, metadata, redirectUri, { SWIGGY_CLIENT_ID: "configured" })).toBe("configured");
    expect(rpc).not.toHaveBeenCalled();
    expect(calls.filter((call) => call.url.endsWith("/auth/register"))).toHaveLength(0);
  });

  it("keeps the client another request stored first", async () => {
    mockSwiggyFetch({ register: { body: { client_id: "late" } } });
    const { supabase, db } = fakeSupabase();
    const metadata = await fetchServerMetadata({});
    const original = supabase.rpc;
    let first = true;
    (supabase as unknown as { rpc: unknown }).rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "swiggy_save_client" && first) {
        first = false;
        db.clients.set(redirectUri, "early");
      }
      return (original as unknown as (f: string, a: Record<string, unknown>) => unknown)(fn, args);
    });
    expect(await ensureClient(supabase, metadata, redirectUri, {})).toBe("early");
  });
});

describe("authorization and tokens", () => {
  it("builds an authorize URL with every required parameter", async () => {
    mockSwiggyFetch();
    const metadata = await fetchServerMetadata({});
    const url = new URL(
      buildAuthorizeUrl(metadata, { clientId: "c1", redirectUri: "http://localhost:3000/api/swiggy/callback", challenge: "ch", state: "st" }),
    );
    expect(url.origin + url.pathname).toBe("https://mcp.swiggy.com/auth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "c1",
      redirect_uri: "http://localhost:3000/api/swiggy/callback",
      code_challenge: "ch",
      code_challenge_method: "S256",
      state: "st",
      scope: "mcp:tools",
    });
  });

  it("exchanges a code with a JSON body and computes expiry", async () => {
    const { calls } = mockSwiggyFetch({ token: tokenReply(ACCESS, REFRESH) });
    const metadata = await fetchServerMetadata({});
    const now = Date.parse("2026-12-22T10:00:00.000Z");
    const tokens = await exchangeCode(metadata, { code: "code-1", codeVerifier: "v".repeat(43), redirectUri: "http://localhost:3000/api/swiggy/callback", clientId: "c1" }, now);
    const call = calls.find((entry) => entry.url.endsWith("/auth/token"))!;
    expect(call.method).toBe("POST");
    expect(call.headers["Content-Type"]).toBe("application/json");
    expect(call.body).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      code_verifier: "v".repeat(43),
      redirect_uri: "http://localhost:3000/api/swiggy/callback",
      client_id: "c1",
    });
    expect(tokens).toEqual({
      accessToken: ACCESS,
      refreshToken: REFRESH,
      accessExpiresAt: "2026-12-27T10:00:00.000Z",
      refreshExpiresAt: null,
      scope: "mcp:tools",
    });
  });

  it("refreshes with the rotating refresh token", async () => {
    const { calls } = mockSwiggyFetch({ token: tokenReply() });
    const metadata = await fetchServerMetadata({});
    const tokens = await refreshTokens(metadata, { refreshToken: REFRESH, clientId: "c1" });
    expect(calls.find((entry) => entry.url.endsWith("/auth/token"))!.body).toEqual({
      grant_type: "refresh_token",
      refresh_token: REFRESH,
      client_id: "c1",
    });
    expect(tokens).toMatchObject({ accessToken: NEW_ACCESS, refreshToken: NEW_REFRESH });
  });

  it.each([
    ["invalid_grant", { status: 400, body: { error: "invalid_grant" } }, { kind: "invalid_grant", status: 400 }],
    ["rate limiting", { status: 429, body: {}, headers: { "retry-after": "17" } }, { kind: "rate_limited", retryAfterSeconds: 17 }],
    ["a server error", { status: 502, body: {} }, { kind: "unavailable", status: 502 }],
    ["a non-bearer token", { body: { access_token: "x", token_type: "mac", expires_in: 10 } }, { kind: "unavailable" }],
  ])("maps %s without retrying", async (_label, reply, expected) => {
    const { calls } = mockSwiggyFetch({ token: reply });
    const metadata = await fetchServerMetadata({});
    await expect(refreshTokens(metadata, { refreshToken: REFRESH, clientId: "c1" })).rejects.toMatchObject(expected);
    expect(calls.filter((entry) => entry.url.endsWith("/auth/token"))).toHaveLength(1);
  });

  it("logs out best-effort and never throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { calls } = mockSwiggyFetch({ logout: { status: 500 } });
    const metadata = await fetchServerMetadata({});
    expect(await logout(metadata, { accessToken: ACCESS, refreshToken: REFRESH, clientId: "c1" })).toBe(false);
    const call = calls.find((entry) => entry.url.endsWith("/auth/logout"))!;
    expect(call.headers.Authorization).toBe(`Bearer ${ACCESS}`);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(ACCESS);
  });
});
