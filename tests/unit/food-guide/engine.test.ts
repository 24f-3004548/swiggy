import { afterEach, describe, expect, it, vi } from "vitest";
import { runFoodGuide } from "../../../src/lib/food-guide/orchestrator";
import type { DemoPoolHint, GuideIntent, GuideRequest, GuideResponse } from "../../../src/lib/food-guide/types";
import { DEMO_ITEMS } from "../../../src/lib/marketplace/demo-catalog";
import { quoteStudent } from "../../../src/lib/pricing";

/**
 * Deterministic engine tests in demo mode (no Supabase, no providers), plus
 * Sarvam behaviour with a mocked fetch. Live provider calls are not made here.
 */

const NOW = new Date("2026-12-21T14:00:00.000Z");
const POOL: DemoPoolHint = {
  id: "demo-pool-gate-2",
  restaurantId: "midnight-biryani",
  hubId: "gate-2",
  status: "OPEN",
  participants: 3,
  capacity: 6,
  closesAt: "2026-12-21T14:10:00.000Z",
  joined: false,
};

function ask(
  query: string,
  options: { previous?: GuideIntent | null; pools?: DemoPoolHint[]; cart?: string | null; env?: Record<string, string> } = {},
): Promise<GuideResponse> {
  const request: GuideRequest = {
    hubId: "gate-2",
    query,
    previous: options.previous ?? null,
    requestId: "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d",
    demo: { pools: options.pools ?? [POOL], cartRestaurantId: options.cart ?? null },
  };
  return runFoodGuide(request, { account: null, now: NOW, env: options.env ?? {} });
}

const ids = (response: GuideResponse) => response.results.map((result) => result.itemId);
const item = (id: string) => DEMO_ITEMS.find((candidate) => candidate.id === id)!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("grounded results", () => {
  it("never suggests unavailable dishes, and every result is a real catalog item", async () => {
    for (const query of ["biryani", "non veg", "something filling", "high protein", "start over"]) {
      const response = await ask(query);
      expect(ids(response)).not.toContain("mutton-biryani");
      for (const id of ids(response)) expect(item(id).available).toBe(true);
    }
  });

  it("prices every result with the pricing engine, including solo delivery", async () => {
    const { results } = await ask("something filling");
    for (const result of results) {
      const source = item(result.itemId);
      const quote = quoteStudent({
        participants: 1,
        subtotalPaise: source.pricePaise,
        packagingPaise: source.packagingPaise,
        taxPaise: source.taxPaise,
        discountPaise: 0,
      });
      expect(result.price).toEqual({
        subtotalPaise: quote.subtotalPaise,
        packagingPaise: quote.packagingPaise,
        taxPaise: quote.taxPaise,
        soloDeliveryPaise: 4000,
        soloTotalPaise: quote.totalPaise,
      });
    }
  });

  it("applies the budget to the complete estimate, counting a joinable pool", async () => {
    const response = await ask("Find something filling under ₹150");
    for (const result of response.results) {
      const best = Math.min(result.price.soloTotalPaise, result.pool?.pooledTotalPaise ?? Infinity);
      expect(best).toBeLessThanOrEqual(15000);
      expect(result.attributes.filling).toBe(true);
    }
    const bowl = response.results.find((result) => result.itemId === "spicy-paneer-rice-bowl");
    expect(bowl).toMatchObject({
      fitsBudgetOnlyWithPool: true,
      price: { soloTotalPaise: 18000 },
      pool: { participants: 3, pooledDeliveryPaise: 0, pooledTotalPaise: 14000, estimatedSavingsPaise: 4000 },
    });
  });

  it("matches the Hinglish example: spicy, under ₹150 all-in", async () => {
    const response = await ask("Bhai 150 ke andar kuch spicy bata");
    expect(response.intent).toMatchObject({ budgetPaise: 15000, spicy: true });
    expect(response.understood).toEqual(["Under ₹150", "Spicy", "Gate 2"]);
    expect(response.results.length).toBeGreaterThan(0);
    for (const result of response.results) expect(result.spicy).toBe(true);
  });

  it("enforces dietary constraints as hard filters", async () => {
    for (const [query, allowed] of [
      ["Show vegetarian meals under ₹200", ["vegetarian", "vegan", "jain"]],
      ["vegan", ["vegan"]],
      ["jain food", ["jain"]],
    ] as const) {
      const response = await ask(query);
      expect(response.results.length).toBeGreaterThan(0);
      for (const result of response.results) expect(allowed).toContain(result.dietary);
    }
  });

  it("only claims protein or filling from catalog attributes, labelled as simulated", async () => {
    const { results } = await ask("Something high protein near Gate 2");
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      expect(result.attributes).toMatchObject({ highProtein: true, source: "simulated-catalog" });
      expect(result.reasons).toContain("High protein (simulated catalog tag)");
    }
  });

  it("keeps drinks and desserts out of meal searches unless asked", async () => {
    const meals = await ask("vegetarian under 200");
    expect(meals.results.some((result) => ["Beverages", "Desserts"].includes(result.category))).toBe(false);
    const chai = await ask("chai");
    expect(chai.results.map((result) => result.category)).toContain("Beverages");
  });

  it("returns a small, varied set", async () => {
    const { results } = await ask("start over");
    expect(results.length).toBeLessThanOrEqual(6);
    const perRestaurant = new Map<string, number>();
    for (const result of results) perRestaurant.set(result.restaurant.id, (perRestaurant.get(result.restaurant.id) ?? 0) + 1);
    expect(Math.max(...perRestaurant.values())).toBeLessThanOrEqual(2);
  });

  it("is deterministic", async () => {
    const strip = ({ queryId: _id, ...rest }: GuideResponse) => (void _id, rest);
    expect(strip(await ask("Bhai 150 ke andar kuch spicy bata"))).toEqual(strip(await ask("Bhai 150 ke andar kuch spicy bata")));
  });
});

describe("pools and groups", () => {
  it("finds pools with zero delivery only", async () => {
    const response = await ask("Find me a pool with zero delivery");
    expect(response.results.length).toBeGreaterThan(0);
    for (const result of response.results) expect(result.pool?.pooledDeliveryPaise).toBe(0);
  });

  it("returns nothing for pool requests when there are no pools, and says so", async () => {
    const response = await ask("Find me a pool with zero delivery", { pools: [] });
    expect(response.results).toEqual([]);
    expect(response.message).toMatch(/^No meals/);
    expect(response.followUps.map((followUp) => followUp.label)).toContain("Clear filters");
  });

  it("ignores closed, expired and other-hub pools", async () => {
    const response = await ask("pool", {
      pools: [
        { ...POOL, id: "a", status: "LOCKED" },
        { ...POOL, id: "b", closesAt: "2026-12-21T13:59:00.000Z" },
        { ...POOL, id: "c", hubId: "hostel-b" },
      ],
    });
    expect(response.results).toEqual([]);
  });

  it("does not offer a pool the viewer cannot join", async () => {
    const full = await ask("pool", { pools: [{ ...POOL, participants: 6 }] });
    expect(full.results).toEqual([]);
    const otherCart = await ask("pool", { cart: "campus-dosa-co" });
    expect(otherCart.results).toEqual([]);
    const inAnother = await ask("pool", {
      pools: [POOL, { ...POOL, id: "mine", restaurantId: "momo-junction", joined: true }],
    });
    expect(inAnother.results.every((result) => result.pool?.poolId === "mine")).toBe(true);
  });

  it("estimates a roommate pool without inventing a real one", async () => {
    const response = await ask("What can I order with my roommate?", { pools: [] });
    expect(response.intent.groupSize).toBe(2);
    for (const result of response.results) {
      expect(result.pool).toBeNull();
      expect(result.group).toMatchObject({ size: 2, deliveryPaise: 2000 });
      expect(result.group!.estimatedSavingsPaise).toBe(2000);
    }
  });

  it("prefers the student's cart restaurant", async () => {
    const response = await ask("something filling", { cart: "desi-thali-house", pools: [] });
    expect(response.results[0].restaurant.id).toBe("desi-thali-house");
    expect(response.results[0].matchesCart).toBe(true);
  });
});

describe("conversation", () => {
  it("refines with follow-ups", async () => {
    const first = await ask("Show vegetarian meals under ₹200");
    const cheaper = await ask("Show cheaper options", { previous: first.intent });
    const totals = cheaper.results.map((result) => Math.min(result.price.soloTotalPaise, result.pool?.pooledTotalPaise ?? Infinity));
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
    expect(cheaper.understood).toContain("Cheapest first");

    const spicy = await ask("biryani", {});
    const veg = await ask("Make it vegetarian", { previous: spicy.intent });
    expect(veg.intent).toMatchObject({ categories: ["Biryani"], dietary: "vegetarian" });
    expect(ids(veg)).toEqual(["veg-dum-biryani"]);
  });

  it("asks for detail when nothing is understood, but still shows picks", async () => {
    const response = await ask("hello there");
    expect(response.clarification).toMatch(/budget/);
    expect(response.results.length).toBeGreaterThan(0);
  });

  it("offers follow-ups that the engine understands", async () => {
    const first = await ask("something filling");
    for (const followUp of first.followUps) {
      const next = await ask(followUp.query, { previous: first.intent });
      expect(next.intent).not.toEqual(first.intent);
    }
  });

  it("rejects unknown hubs", async () => {
    await expect(
      runFoodGuide(
        { hubId: "gate-9", query: "biryani", previous: null, requestId: "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d" },
        { account: null, now: NOW, env: {} },
      ),
    ).rejects.toMatchObject({ code: "unknown_hub" });
  });
});

describe("providers", () => {
  it("reports unconfigured providers and answers from the rules engine", async () => {
    const response = await ask("biryani");
    expect(response).toMatchObject({
      source: "demo",
      fallbackReason: null,
      providers: { sarvam: "unconfigured", swiggyMcp: "unconfigured" },
      provenance: { intent: "rules", catalog: "demo", pools: "browser-demo" },
      liveListings: [],
    });
  });

  it("never uses a shared Swiggy token: signed-out searches report live listings as unconfigured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await ask("biryani", {
      env: { SWIGGY_MCP_URL: "https://mcp.swiggy.com/food", SWIGGY_MCP_TOKEN: "shared-token", SWIGGY_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64") },
    });
    expect(response).toMatchObject({ providers: { swiggyMcp: "unconfigured" }, liveListings: [], source: "demo" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("can be forced to fail for tests", async () => {
    const response = await ask("biryani", { env: { FOOD_GUIDE_FORCE_PROVIDER_FAILURE: "1", SARVAM_API_KEY: "sk_test" } });
    expect(response).toMatchObject({
      source: "demo",
      fallbackReason: "Food Guide couldn't reach live restaurant data. Showing demo results.",
      providers: { sarvam: "failed", swiggyMcp: "failed" },
    });
    expect(response.results.length).toBeGreaterThan(0);
  });

  function sarvamReturns(content: unknown, status = 200, finishReason = "stop") {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            { message: { content: typeof content === "string" ? content : JSON.stringify(content) }, finish_reason: finishReason },
          ],
        }),
        { status },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  const env = { SARVAM_API_KEY: "sk_test_secret" };
  const empty = { budgetRupees: null, dietary: null, spicy: null, groupSize: null, sort: null, terms: [] };

  it("lets Sarvam fill gaps but never override the rules", async () => {
    sarvamReturns({ ...empty, budgetRupees: 999, terms: ["momos", "pizza"], dietary: "vegan" });
    const response = await ask("kuch 150 ke andar", { env });
    expect(response.provenance.intent).toBe("sarvam");
    expect(response.providers.sarvam).toBe("ok");
    expect(response.source).toBe("live");
    // Rules found ₹150, so the model's ₹999 is ignored. "pizza" is not in the vocabulary.
    expect(response.intent).toMatchObject({ budgetPaise: 15000, categories: ["Momos"], dietary: "vegan" });
  });

  it("ignores categories, restaurants and attributes the model invents", async () => {
    // Shapes seen from the live model for "something spicy under 150".
    sarvamReturns({
      ...empty,
      budgetRupees: 150,
      spicy: true,
      categories: ["Snacks", "Biryani"],
      restaurantIds: ["midnight-biryani"],
      highProtein: true,
      filling: true,
      zeroDelivery: true,
      terms: ["something", "spicy", "under", "150"],
    });
    const response = await ask("something spicy under 150", { env });
    expect(response.intent).toMatchObject({
      budgetPaise: 15000, spicy: true, categories: [], restaurantIds: [], terms: [],
      highProtein: false, filling: false, zeroDelivery: false, poolOnly: false,
    });
    expect(response.results.length).toBeGreaterThan(0);
  });

  it("ignores a pool preference the model infers from company", async () => {
    sarvamReturns({ ...empty, poolOnly: true, groupSize: 2, terms: ["roommate", "biryani"] });
    const response = await ask("roommate ke saath biryani", { env });
    expect(response.intent).toMatchObject({ poolOnly: false, groupSize: 2, categories: ["Biryani"] });
    expect(response.results.length).toBeGreaterThan(0);
  });

  it("maps a pool request to the pool preference, not a search term", async () => {
    sarvamReturns({ ...empty, dietary: "vegetarian", poolOnly: true, sort: "cheapest", terms: ["sasta", "veg", "khana", "pool"] });
    const response = await ask("sasta veg khana pool ke saath", { env });
    expect(response.intent).toMatchObject({ poolOnly: true, sort: "cheapest", dietary: "vegetarian", terms: [], categories: [] });
  });

  it("keeps valid fields when one field is malformed and accepts fenced JSON", async () => {
    sarvamReturns('```json\n{"budgetRupees": "lots", "spicy": true, "groupSize": 99}\n```');
    const response = await ask("kuch teekha", { env });
    expect(response.providers.sarvam).toBe("ok");
    expect(response.intent).toMatchObject({ budgetPaise: null, spicy: true, groupSize: null });
  });

  it("asks once more when the answer is truncated", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"budgetRupees": 120,\n   \n   ' }, finish_reason: "length" }] })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"budgetRupees":120,"terms":["dosa"]}' }, finish_reason: "stop" }] })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const response = await ask("dosa 120 tak", { env });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(response.providers.sarvam).toBe("ok");
    expect(response.intent).toMatchObject({ budgetPaise: 12000, categories: ["South Indian"] });
  });

  it("falls back to rules when every answer is truncated", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = sarvamReturns('{"budgetRupees": 120,', 200, "length");
    const response = await ask("biryani", { env });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(response.providers.sarvam).toBe("failed");
    expect(response.provenance.intent).toBe("rules");
    expect(response.results.length).toBeGreaterThan(0);
  });

  it("sends the key only in the request header and never logs it or the query", async () => {
    const fetchMock = sarvamReturns(empty);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await ask("biryani", { env });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.sarvam.ai/v1/chat/completions");
    expect((init.headers as Record<string, string>)["api-subscription-key"]).toBe("sk_test_secret");
    expect(String(init.body)).not.toContain("sk_test_secret");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/sk_test_secret|biryani/);
  });

  it.each([
    ["invalid JSON", "not json"],
    ["a non-object", "[1, 2, 3]"],
  ])("falls back to rules when Sarvam returns %s", async (_label, content) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    sarvamReturns(content);
    const response = await ask("biryani", { env });
    expect(response.providers.sarvam).toBe("failed");
    expect(response.provenance.intent).toBe("rules");
    expect(response.fallbackReason).toMatch(/language service/);
    expect(response.results.length).toBeGreaterThan(0);
  });

  it("falls back on authentication failure without retrying", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = sarvamReturns({}, 403);
    const response = await ask("biryani", { env });
    expect(response.providers.sarvam).toBe("failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back on timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw Object.assign(new Error("The operation timed out."), { name: "TimeoutError" });
      }),
    );
    const response = await ask("biryani", { env });
    expect(response.providers.sarvam).toBe("failed");
    expect(response.results.length).toBeGreaterThan(0);
  });
});
