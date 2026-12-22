import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeConnection, getStatus } from "../../../src/lib/swiggy/connection";
import { openTokens, sealTokens } from "../../../src/lib/swiggy/crypto";
import { clearMetadataCache } from "../../../src/lib/swiggy/oauth";
import { ACCESS, ENV, KEY, NEW_ACCESS, NEW_REFRESH, REFRESH, fakeSupabase, mockSwiggyFetch, tokenReply, type Row } from "./helpers";

const NOW = Date.parse("2026-12-22T10:00:00.000Z");
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

function row(overrides: Partial<Row> = {}, tokens = { accessToken: ACCESS, refreshToken: REFRESH as string | null }): Row {
  return {
    tokenCiphertext: sealTokens(KEY, tokens),
    accessExpiresAt: iso(3 * 24 * 3600 * 1000),
    refreshExpiresAt: null,
    scope: "mcp:tools",
    clientId: "client-1",
    connectedAt: iso(-1000),
    version: 3,
    ...overrides,
  };
}

beforeEach(() => {
  clearMetadataCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("status", () => {
  it("is unavailable without a valid token key or MCP URL", async () => {
    const { supabase, rpc } = fakeSupabase({ row: row() });
    expect(await getStatus(supabase, {}, NOW)).toEqual({
      state: "unavailable",
      guestDiscovery: false,
      expiresAt: null,
      reason: "SWIGGY_TOKEN_KEY is not configured",
      attribution: "Powered by Swiggy",
    });
    expect((await getStatus(supabase, { ...ENV, SWIGGY_MCP_URL: "https://evil.example/mcp" }, NOW)).state).toBe("unavailable");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reports disconnected, connected and expired", async () => {
    expect((await getStatus(fakeSupabase().supabase, ENV, NOW)).state).toBe("disconnected");
    expect(await getStatus(fakeSupabase({ row: row() }).supabase, ENV, NOW)).toMatchObject({
      state: "connected",
      expiresAt: iso(3 * 24 * 3600 * 1000),
    });
    expect((await getStatus(fakeSupabase({ row: row({ accessExpiresAt: iso(-1) }) }).supabase, ENV, NOW)).state).toBe("expired");
    expect((await getStatus(fakeSupabase({ row: row({ tokenCiphertext: "A".repeat(60) }) }).supabase, ENV, NOW)).state).toBe("expired");
  });

  it("never includes tokens", async () => {
    const status = await getStatus(fakeSupabase({ row: row() }).supabase, ENV, NOW);
    expect(JSON.stringify(status)).not.toMatch(/SECRET|ciphertext/i);
  });
});

describe("active connection", () => {
  it("throws not connected, expired or unavailable", async () => {
    await expect(activeConnection(fakeSupabase().supabase, ENV, () => NOW)).rejects.toMatchObject({ code: "swiggy_not_connected" });
    await expect(activeConnection(fakeSupabase({ row: row() }).supabase, {}, () => NOW)).rejects.toMatchObject({ code: "swiggy_unavailable" });
    // An access token that already expired cannot be refreshed.
    const { fetchMock } = mockSwiggyFetch();
    await expect(
      activeConnection(fakeSupabase({ row: row({ accessExpiresAt: iso(-1) }) }).supabase, ENV, () => NOW),
    ).rejects.toMatchObject({ code: "swiggy_expired" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses a fresh token without refreshing", async () => {
    const { fetchMock } = mockSwiggyFetch();
    const active = await activeConnection(fakeSupabase({ row: row() }).supabase, ENV, () => NOW);
    expect(active.accessToken).toBe(ACCESS);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes proactively within 60 s, rotating the refresh token under the version guard", async () => {
    const { calls } = mockSwiggyFetch({ token: tokenReply() });
    const { supabase, db, rpc } = fakeSupabase({ row: row({ accessExpiresAt: iso(60_000) }) });
    const active = await activeConnection(supabase, ENV, () => NOW);
    expect(active.accessToken).toBe(NEW_ACCESS);
    expect(calls.filter((call) => call.url.endsWith("/auth/token"))).toHaveLength(1);
    const save = rpc.mock.calls.find(([fn]) => fn === "swiggy_save_connection")!;
    expect(save[1]).toMatchObject({ p_expected_version: 3, p_client_id: "client-1" });
    expect(JSON.stringify(save[1])).not.toContain(NEW_ACCESS);
    expect(db.row!.version).toBe(4);
    expect(openTokens(KEY, db.row!.tokenCiphertext)).toEqual({ accessToken: NEW_ACCESS, refreshToken: NEW_REFRESH });
  });

  it("keeps the newer stored rotation when another refresh saved first", async () => {
    mockSwiggyFetch({ token: tokenReply() });
    const { supabase, db } = fakeSupabase({ row: row({ accessExpiresAt: iso(30_000) }) });
    db.bumpBeforeSave = true;
    const active = await activeConnection(supabase, ENV, () => NOW);
    // The stored row is not overwritten by the losing request.
    expect(db.row!.version).toBe(4);
    expect(openTokens(KEY, db.row!.tokenCiphertext)).toEqual({ accessToken: ACCESS, refreshToken: REFRESH });
    // The stored token is about to expire, so this request uses the one it just received.
    expect(active.accessToken).toBe(NEW_ACCESS);
  });

  it("marks the connection expired on invalid_grant and deletes it", async () => {
    mockSwiggyFetch({ token: { status: 400, body: { error: "invalid_grant" } } });
    const { supabase, db } = fakeSupabase({ row: row({ accessExpiresAt: iso(10_000) }) });
    await expect(activeConnection(supabase, ENV, () => NOW)).rejects.toMatchObject({ code: "swiggy_expired", status: 409 });
    expect(db.row).toBeNull();
  });

  it("maps a rate-limited refresh to 429 with retry-after", async () => {
    mockSwiggyFetch({ token: { status: 429, headers: { "retry-after": "42" } } });
    const { supabase, db } = fakeSupabase({ row: row({ accessExpiresAt: iso(10_000) }) });
    await expect(activeConnection(supabase, ENV, () => NOW)).rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 42 });
    expect(db.row).not.toBeNull();
  });

  it("allows one reactive refresh per request", async () => {
    mockSwiggyFetch({ token: tokenReply() });
    const { supabase, db } = fakeSupabase({ row: row() });
    const active = await activeConnection(supabase, ENV, () => NOW);
    expect(await active.refresh()).toBe(NEW_ACCESS);
    await expect(active.refresh()).rejects.toMatchObject({ code: "swiggy_expired" });
    expect(db.row).toBeNull();
  });
});
