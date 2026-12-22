import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderError, RateLimiter } from "../../../src/lib/food-guide/provider";
import { DEMO_CAMPUSES, type Campus } from "../../../src/lib/demo/fixture";
import { McpProviderError } from "../../../src/lib/mcp/client";
import type { ActiveConnection } from "../../../src/lib/swiggy/connection";
import { getRestaurantMenu, searchDishes, searchRestaurants, type DiscoveryDeps } from "../../../src/lib/swiggy/discovery";
import { discoveryLocation, discoveryLocationForHub } from "../../../src/lib/swiggy/location";
import { ACCESS, NEW_ACCESS, SECRETS, SWIGGY_TOOLS, ScriptedSession, USER_ID, envelope } from "./helpers";

const FETCHED_AT = new Date("2026-12-22T10:00:00.000Z");
const location = discoveryLocation("tiss-main")!;

function auth(overrides: Partial<ActiveConnection> = {}) {
  const value: ActiveConnection & { refreshes: number; expired: number } = {
    accessToken: ACCESS,
    refreshes: 0,
    expired: 0,
    async refresh() {
      value.refreshes += 1;
      value.accessToken = NEW_ACCESS;
      return NEW_ACCESS;
    },
    async expire(): Promise<never> {
      value.expired += 1;
      throw Object.assign(new Error("expired"), { code: "swiggy_expired" });
    },
    ...overrides,
  };
  return value;
}

function deps(sessions: ScriptedSession[] | ((token: string) => ScriptedSession)): DiscoveryDeps & { tokens: string[] } {
  const tokens: string[] = [];
  let index = 0;
  return {
    tokens,
    now: () => FETCHED_AT,
    limiter: new RateLimiter(1000, 60_000),
    openSession: async (_url, token) => {
      tokens.push(token);
      return typeof sessions === "function" ? sessions(token) : sessions[index++];
    },
  };
}

const base = (d: DiscoveryDeps, a = auth()) => ({ userId: USER_ID, auth: a, location, env: {}, deps: d });

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("campus location", () => {
  it("uses verified and single-source campus reference points only", () => {
    expect(discoveryLocation("tiss-main")).toEqual({
      campusId: "tiss-main",
      label: "TISS Mumbai Main Campus",
      latitude: 19.0442812,
      longitude: 72.9125607,
      precision: "campus",
      verification: "verified",
    });
    expect(discoveryLocation("tiss-new")?.verification).toBe("single_source");
    expect(discoveryLocationForHub("tiss-new-hostel-5")?.campusId).toBe("tiss-new");
    // The demo campus has no location; unknown campuses have none either.
    expect(discoveryLocation("quad-demo")).toBeNull();
    expect(discoveryLocation("nowhere")).toBeNull();
    const unverified: Campus = { ...DEMO_CAMPUSES[0], id: "x", location: { ...DEMO_CAMPUSES[0].location!, verification: "unverified" } };
    expect(discoveryLocation("x", [unverified])).toBeNull();
  });
});

describe("restaurants", () => {
  it("reads Swiggy's structured payload directly and unwraps JSON-envelope text", async () => {
    const direct = new ScriptedSession(() => ({
      structuredContent: { restaurants: [{ name: "Structured Kitchen" }] },
    }));
    const directResult = await searchRestaurants({ ...base(deps([direct])), query: "biryani" });
    expect(directResult.restaurants.map((restaurant) => restaurant.name)).toEqual(["Structured Kitchen"]);

    const fallback = new ScriptedSession(() => ({
      structuredContent: {},
      content: [
        {
          type: "text",
          text: JSON.stringify({ success: true, data: { restaurants: [{ name: "Envelope Kitchen" }] }, message: "ok" }),
        },
      ],
    }));
    const fallbackResult = await searchRestaurants({ ...base(deps([fallback])), query: "biryani" });
    expect(fallbackResult.restaurants.map((restaurant) => restaurant.name)).toEqual(["Envelope Kitchen"]);
  });

  it("sends campus coordinates, passes through only what Swiggy returned and adds attribution", async () => {
    const session = new ScriptedSession(() =>
      envelope({
        restaurants: [
          {
            id: 123,
            name: "Real Dosa Place",
            cuisines: ["South Indian"],
            avgRating: 4.3,
            costForTwo: "₹300 for two",
            areaName: "Deonar",
            distanceKm: 1.2,
            deliveryTimeMinutes: 25,
            deliveryTimeRange: "20-30 mins",
            veg: true,
            offer: "50% off",
            imageUrl: "https://media-assets.swiggy.com/a.png",
            availabilityStatus: "OPEN",
          },
          { name: "Sparse Kitchen", availabilityStatus: "CLOSED", nextOpenTime: "Opens at 7 pm", imageUrl: "javascript:alert(1)" },
          { name: "Gone", availabilityStatus: "UNAVAILABLE" },
          { cuisines: ["no name"] },
        ],
        nextOffset: 10,
        hasMore: true,
      }),
    );
    const d = deps([session]);
    const result = await searchRestaurants({ ...base(d), query: "dosa", offset: "10" });
    expect(session.calls).toEqual([
      { name: "search_restaurants", args: { query: "dosa", latitude: 19.0442812, longitude: 72.9125607, offset: 10 } },
    ]);
    expect(session.closed).toBe(true);
    expect(d.tokens).toEqual([ACCESS]);
    expect(result).toMatchObject({
      source: "swiggy_live",
      provider: "Swiggy",
      attribution: "Powered by Swiggy",
      fetchedAt: "2026-12-22T10:00:00.000Z",
      location,
      query: "dosa",
      nextOffset: 10,
      hasMore: true,
    });
    expect(result.restaurants).toEqual([
      {
        providerId: "123",
        name: "Real Dosa Place",
        cuisines: ["South Indian"],
        areaName: "Deonar",
        rating: 4.3,
        costForTwo: "₹300 for two",
        distanceKm: 1.2,
        deliveryTime: { minutes: 25, range: "20-30 mins" },
        veg: true,
        offer: "50% off",
        imageUrl: "https://media-assets.swiggy.com/a.png",
        availability: "open",
        nextOpenTime: null,
      },
      {
        providerId: null,
        name: "Sparse Kitchen",
        cuisines: [],
        areaName: null,
        rating: null,
        costForTwo: null,
        distanceKm: null,
        deliveryTime: { minutes: null, range: null },
        veg: null,
        offer: null,
        imageUrl: null,
        availability: "closed",
        nextOpenTime: "Opens at 7 pm",
      },
      expect.objectContaining({ name: "Gone", availability: "unavailable" }),
    ]);
  });

  it("caps results at 20 and treats missing availability as unknown", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: `R${i}` }));
    const session = new ScriptedSession(() => envelope({ restaurants: many }));
    const result = await searchRestaurants({ ...base(deps([session])), query: "x" });
    expect(result.restaurants).toHaveLength(20);
    expect(result.restaurants[0].availability).toBe("unknown");
    expect(result).toMatchObject({ nextOffset: null, hasMore: false });
  });
});

describe("dishes and menus", () => {
  it("labels prices as reported and maps inStock numbers to booleans", async () => {
    const session = new ScriptedSession(() =>
      envelope({
        items: [
          { name: "Paneer Roll", price: 149, isVeg: true, menu_item_id: "m1", inStock: 1, restaurant_id: "r1", restaurant_name: "Roll Co" },
          { name: "Chicken Roll", price: 179, isVeg: false, inStock: 0 },
          { name: "Mystery" },
        ],
        hasMore: false,
      }),
    );
    const result = await searchDishes({ ...base(deps([session])), query: "roll", veg: true });
    expect(session.calls[0]).toEqual({
      name: "search_menu",
      args: { query: "roll", latitude: 19.0442812, longitude: 72.9125607, vegFilter: 1 },
    });
    expect(result.attribution).toBe("Powered by Swiggy");
    expect(result.dishes).toEqual([
      {
        providerId: "m1",
        name: "Paneer Roll",
        description: null,
        price: { amount: 149, unit: "as_reported" },
        veg: true,
        inStock: true,
        imageUrl: null,
        restaurant: { providerId: "r1", name: "Roll Co" },
      },
      expect.objectContaining({ name: "Chicken Roll", veg: false, inStock: false, price: { amount: 179, unit: "as_reported" } }),
      {
        providerId: null,
        name: "Mystery",
        description: null,
        price: null,
        veg: null,
        inStock: null,
        imageUrl: null,
        restaurant: { providerId: null, name: null },
      },
    ]);
  });

  it("reads a menu page with at most 8 items per page", async () => {
    const session = new ScriptedSession(() =>
      envelope({
        restaurant: { id: "r9", name: "Campus Cafe", areaName: "Chembur", isOpen: true, slaString: "25-30 MINS" },
        categories: [{ title: "Rolls", items: [{ id: "i1", name: "Veg Roll", price: 99, inStock: 2, isVeg: true }], hasMoreItems: true }],
        page: 2,
        hasMore: true,
      }),
    );
    const menu = await getRestaurantMenu({ ...base(deps([session])), restaurantId: "r9", page: 2 });
    expect(session.calls[0]).toEqual({
      name: "get_restaurant_menu",
      args: { restaurantId: "r9", latitude: 19.0442812, longitude: 72.9125607, page: 2, pageSize: 8 },
    });
    expect(menu).toMatchObject({
      attribution: "Powered by Swiggy",
      restaurant: { providerId: "r9", name: "Campus Cafe", areaName: "Chembur", isOpen: true, deliveryTime: "25-30 MINS" },
      categories: [
        {
          title: "Rolls",
          hasMoreDishes: true,
          dishes: [
            {
              providerId: "i1",
              name: "Veg Roll",
              price: { amount: 99, unit: "as_reported" },
              inStock: true,
              veg: true,
              restaurant: { providerId: "r9", name: "Campus Cafe" },
            },
          ],
        },
      ],
      page: 2,
      hasMore: true,
    });
  });

  it("uses campus coordinates when the live menu schema wrongly requires a saved address", async () => {
    const tools = SWIGGY_TOOLS.map((tool) =>
      tool.name === "get_restaurant_menu"
        ? {
            ...tool,
            inputSchema: {
              type: "object",
              properties: {
                restaurantId: { type: "string" },
                addressId: { type: "string" },
                page: { type: "number" },
                pageSize: { type: "number" },
              },
              required: ["restaurantId", "addressId"],
            },
          }
        : tool,
    );
    const session = new ScriptedSession(
      () => envelope({ restaurant: { id: "r9", name: "Campus Cafe" }, categories: [], page: 1, hasMore: false }),
      tools,
    );
    await getRestaurantMenu({ ...base(deps([session])), restaurantId: "r9", page: 1 });

    expect(session.calls).toEqual([
      {
        name: "get_restaurant_menu",
        args: { restaurantId: "r9", latitude: 19.0442812, longitude: 72.9125607, page: 1, pageSize: 8 },
      },
    ]);
    expect(session.calls[0].args).not.toHaveProperty("addressId");
  });

  it("flattens Swiggy's nested menu categories into display sections", async () => {
    const session = new ScriptedSession(() =>
      envelope({
        restaurant: { id: "r9", name: "Campus Cafe" },
        categories: [
          {
            title: "Meals",
            subcategories: [{ title: "Biryani", items: [{ id: "i1", name: "Chicken Biryani", price: 249 }] }],
          },
        ],
        page: 1,
        hasMore: false,
      }),
    );
    const menu = await getRestaurantMenu({ ...base(deps([session])), restaurantId: "r9", page: 1 });

    expect(menu.categories).toEqual([
      {
        title: "Meals / Biryani",
        dishes: [
          {
            providerId: "i1",
            name: "Chicken Biryani",
            description: null,
            price: { amount: 249, unit: "as_reported" },
            veg: null,
            inStock: null,
            imageUrl: null,
            restaurant: { providerId: "r9", name: "Campus Cafe" },
          },
        ],
        hasMoreDishes: false,
      },
    ]);
  });
});

describe("safety", () => {
  it("only calls allowlisted read tools and never get_addresses, cart or order tools", async () => {
    const sessions: ScriptedSession[] = [];
    const d = deps(() => {
      const session = new ScriptedSession((name) =>
        name === "search_menu" ? envelope({ items: [] }) : name === "search_restaurants" ? envelope({ restaurants: [] }) : envelope({ restaurant: { id: "r", name: "R" }, categories: [] }),
      );
      sessions.push(session);
      return session;
    });
    await searchRestaurants({ ...base(d), query: "a" });
    await searchDishes({ ...base(d), query: "a" });
    await getRestaurantMenu({ ...base(d), restaurantId: "r", page: 1 });
    const called = sessions.flatMap((session) => session.calls.map((call) => call.name));
    expect(called).toEqual(["search_restaurants", "search_menu", "get_restaurant_menu"]);
    expect(called).not.toContain("get_addresses");
  });

  it("refuses a listed tool annotated destructive, or requiring inputs Quad does not send", async () => {
    const destructive = SWIGGY_TOOLS.map((tool) => (tool.name === "search_menu" ? { ...tool, annotations: { destructiveHint: true } } : tool));
    const session = new ScriptedSession(() => envelope({ items: [] }), destructive);
    await expect(searchDishes({ ...base(deps([session])), query: "a" })).rejects.toMatchObject({ code: "swiggy_unavailable" });
    expect(session.calls).toEqual([]);

    const needsAddress = SWIGGY_TOOLS.map((tool) =>
      tool.name === "search_restaurants" ? { ...tool, inputSchema: { type: "object", required: ["query", "addressId"] } } : tool,
    );
    const other = new ScriptedSession(() => envelope({ restaurants: [] }), needsAddress);
    await expect(searchRestaurants({ ...base(deps([other])), query: "a" })).rejects.toMatchObject({ code: "swiggy_unavailable" });
    expect(other.calls).toEqual([]);
  });

  it("reports failures instead of empty results", async () => {
    for (const reply of [
      envelope(null, false),
      { isError: true },
      { structuredContent: { unexpected: [] } },
      { structuredContent: { success: false, error: { message: "failed" } } },
      envelope({ nope: 1 }),
    ]) {
      const session = new ScriptedSession(() => reply);
      await expect(searchRestaurants({ ...base(deps([session])), query: "a" })).rejects.toMatchObject({ code: "swiggy_unavailable" });
      expect(session.closed).toBe(true);
    }
  });
});

describe("authorization and limits", () => {
  it("refreshes once on 401 and retries with the new token", async () => {
    const first = new ScriptedSession(() => {
      throw new McpProviderError("unauthorized", 401);
    });
    const second = new ScriptedSession(() => envelope({ restaurants: [{ name: "Ok" }] }));
    const d = deps([first, second]);
    const a = auth();
    const result = await searchRestaurants({ ...base(d, a), query: "a" });
    expect(result.restaurants).toHaveLength(1);
    expect(a.refreshes).toBe(1);
    expect(d.tokens).toEqual([ACCESS, NEW_ACCESS]);
    expect(first.closed && second.closed).toBe(true);
  });

  it("expires after a second 401, or immediately on 419", async () => {
    const unauthorized = () =>
      new ScriptedSession(() => {
        throw new McpProviderError("unauthorized", 401);
      });
    const a = auth();
    await expect(searchRestaurants({ ...base(deps([unauthorized(), unauthorized()]), a), query: "a" })).rejects.toMatchObject({
      code: "swiggy_expired",
    });
    expect(a).toMatchObject({ refreshes: 1, expired: 1 });

    const revoked = auth();
    const session = new ScriptedSession(() => {
      throw new McpProviderError("unauthorized", 419);
    });
    await expect(searchRestaurants({ ...base(deps([session]), revoked), query: "a" })).rejects.toMatchObject({ code: "swiggy_expired" });
    expect(revoked).toMatchObject({ refreshes: 0, expired: 1 });
  });

  it("maps Swiggy 429 to rate_limited with retry-after, and limits each student", async () => {
    const session = new ScriptedSession(() => {
      throw new McpProviderError("rate_limited", 429, 12);
    });
    await expect(searchRestaurants({ ...base(deps([session])), query: "a" })).rejects.toMatchObject({
      code: "rate_limited",
      status: 429,
      retryAfterSeconds: 12,
    });

    const limited = deps(() => new ScriptedSession(() => envelope({ restaurants: [] })));
    limited.limiter = new RateLimiter(1, 60_000);
    await searchRestaurants({ ...base(limited), query: "a" });
    await expect(searchRestaurants({ ...base(limited), query: "a" })).rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 60 });
  });

  it("maps timeouts and server errors to swiggy_unavailable without leaking tokens to logs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const error of [new ProviderError("timeout"), new McpProviderError("server", 502)]) {
      const session = new ScriptedSession(() => {
        throw error;
      });
      await expect(searchRestaurants({ ...base(deps([session])), query: "a" })).rejects.toMatchObject({ code: "swiggy_unavailable" });
    }
    const logged = JSON.stringify(warn.mock.calls);
    for (const secret of SECRETS) expect(logged).not.toContain(secret);
  });
});
