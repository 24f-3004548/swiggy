import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimiter } from "../../../src/lib/food-guide/provider";
import { McpProviderError } from "../../../src/lib/mcp/client";
import { sealTokens } from "../../../src/lib/swiggy/crypto";
import { guideLiveListings } from "../../../src/lib/swiggy/food-guide";
import { ACCESS, ENV, KEY, REFRESH, ScriptedSession, USER_ID, envelope, fakeSupabase, type Row } from "./helpers";

const row = (): Row => ({
  tokenCiphertext: sealTokens(KEY, { accessToken: ACCESS, refreshToken: REFRESH }),
  accessExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  refreshExpiresAt: null,
  scope: "mcp:tools",
  clientId: "c1",
  connectedAt: new Date().toISOString(),
  version: 1,
});

const deps = (session: ScriptedSession) => ({ openSession: vi.fn(async () => session), limiter: new RateLimiter(100, 60_000) });

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("Food Guide live listings", () => {
  it("is unconfigured when signed out, not connected or without a key, even with a shared token set", async () => {
    const session = new ScriptedSession(() => envelope({ items: [] }));
    const d = deps(session);
    const withSharedToken = { ...ENV, SWIGGY_MCP_TOKEN: "shared-token" };
    expect(await guideLiveListings(null, "tiss-main-gate", "biryani", withSharedToken, d)).toEqual({ state: "unconfigured", listings: [] });
    const account = { supabase: fakeSupabase().supabase, userId: USER_ID };
    expect(await guideLiveListings(account, "tiss-main-gate", "biryani", withSharedToken, d)).toEqual({ state: "unconfigured", listings: [] });
    const connected = { supabase: fakeSupabase({ row: row() }).supabase, userId: USER_ID };
    expect(await guideLiveListings(connected, "tiss-main-gate", "biryani", { SWIGGY_MCP_TOKEN: "shared-token" }, d)).toEqual({
      state: "unconfigured",
      listings: [],
    });
    expect(d.openSession).not.toHaveBeenCalled();
  });

  it("skips hubs whose campus has no usable reference point", async () => {
    const session = new ScriptedSession(() => envelope({ items: [] }));
    const d = deps(session);
    const connected = { supabase: fakeSupabase({ row: row() }).supabase, userId: USER_ID };
    expect((await guideLiveListings(connected, "gate-2", "biryani", ENV, d)).state).toBe("skipped");
    expect(d.openSession).not.toHaveBeenCalled();
  });

  it("searches dishes with the student's token at the hub's campus and never converts prices", async () => {
    const session = new ScriptedSession(() =>
      envelope({ items: [{ name: "Chicken Biryani", price: 249, restaurant_name: "Real Biryani House" }, { name: "Veg Biryani" }] }),
    );
    const d = deps(session);
    const connected = { supabase: fakeSupabase({ row: row() }).supabase, userId: USER_ID };
    const result = await guideLiveListings(connected, "tiss-new-hostel-5", "  biryani  ", ENV, d);
    expect(result).toEqual({
      state: "ok",
      listings: [
        { name: "Chicken Biryani", restaurantName: "Real Biryani House", pricePaise: null, providerPrice: { amount: 249, unit: "as_reported" }, url: null },
        { name: "Veg Biryani", restaurantName: "", pricePaise: null, providerPrice: null, url: null },
      ],
    });
    expect(d.openSession.mock.calls[0]).toEqual([expect.any(URL), ACCESS]);
    expect(session.calls[0]).toEqual({ name: "search_menu", args: { query: "biryani", latitude: 19.0407254, longitude: 72.9128227 } });
  });

  it("reports failed when Swiggy fails", async () => {
    const session = new ScriptedSession(() => {
      throw new McpProviderError("server", 502);
    });
    const connected = { supabase: fakeSupabase({ row: row() }).supabase, userId: USER_ID };
    expect(await guideLiveListings(connected, "tiss-main-gate", "biryani", ENV, deps(session))).toEqual({ state: "failed", listings: [] });
  });
});
