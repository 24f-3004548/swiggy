import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_CAMPUSES } from "../../../src/lib/demo/fixture";
import { DEFAULT_INTENT, mergeIntent, parseQuery, type CatalogVocabulary } from "../../../src/lib/food-guide/intent";
import { runFoodGuide, scheduleTarget } from "../../../src/lib/food-guide/orchestrator";
import { parseGuideRequest } from "../../../src/lib/food-guide/schemas";
import type { GuideRequest, GuideResponse } from "../../../src/lib/food-guide/types";
import { DEMO_ITEM_DETAILS, DEMO_ITEMS, DEMO_RESTAURANTS } from "../../../src/lib/marketplace/demo-catalog";
import type { Pool } from "../../../src/lib/pools/types";
import type { Slot, SlotStatus } from "../../../src/lib/scheduling/types";
import type { QuadSupabaseClient } from "../../../src/lib/supabase/server";

/**
 * Zero-Wait suggestions and campus pricing in Food Guide. Account mode uses a
 * fake Supabase client (catalog reads and RPCs); pools and cart reads are
 * stubbed. No network calls.
 */

const { listPoolsMock } = vi.hoisted(() => ({ listPoolsMock: vi.fn() }));

vi.mock("@/lib/pools/repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pools/repository")>()),
  listPools: listPoolsMock,
}));
vi.mock("@/lib/marketplace/repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/marketplace/repository")>()),
  fetchCart: vi.fn(async (_supabase: unknown, _userId: string, hubId: string) => ({
    hubId,
    restaurantId: null,
    lines: [],
    version: 0,
    quote: null,
  })),
}));

const vocabulary: CatalogVocabulary = {
  categories: [...new Set(Object.values(DEMO_ITEM_DETAILS).map((detail) => detail.category))],
  restaurants: DEMO_RESTAURANTS.map(({ id, name }) => ({ id, name })),
  hubs: DEMO_CAMPUSES.flatMap((campus) => campus.hubs.map(({ id, name }) => ({ id, name }))),
};
const parse = (query: string) => mergeIntent(null, parseQuery(query, vocabulary));

const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
/** 10:00 in Mumbai on 21 December. */
const MORNING = new Date("2026-12-21T04:30:00.000Z");

// ---------------------------------------------------------------------------
// Fake account client
// ---------------------------------------------------------------------------

type RpcCall = { name: string; params: Record<string, unknown> };
type RpcResult = { data: unknown; error: { code: string; message: string } | null };
type SlotHandler = (params: { hubId: string; restaurantId: string; date: string }) => RpcResult;

/** Campus-local "HH:mm" on a date → a slot starting then, 30 minutes long. */
function slot(id: string, date: string, clock: string, status: SlotStatus = "open", remaining = 5): Slot {
  const start = Date.parse(`${date}T${clock}:00+05:30`);
  const iso = (offset: number) => new Date(start + offset * 60_000).toISOString();
  return {
    id,
    startsAt: iso(0),
    endsAt: iso(30),
    capacity: 10,
    remaining,
    status,
    estimatedArrival: { from: iso(5), to: iso(20) },
    simulated: true,
  };
}

/** Every restaurant offers the same clock times with distinct ids. */
const sameSlots =
  (clocks: [string, SlotStatus?][]): SlotHandler =>
  ({ restaurantId, date }) => ({
    data: { slots: clocks.map(([clock, status]) => slot(`${restaurantId}-${date}-${clock}`, date, clock, status)), serverTime: MORNING.toISOString() },
    error: null,
  });

function fakeClient(options: { slots?: SlotHandler; schedule?: unknown } = {}) {
  const calls: RpcCall[] = [];
  const tables: Record<string, unknown[]> = {
    restaurants: DEMO_RESTAURANTS.map((restaurant) => ({
      id: restaurant.id,
      name: restaurant.name,
      cuisines: [...restaurant.cuisines],
      restaurant_hubs: restaurant.hubIds.map((hub_id) => ({ hub_id })),
    })),
    menu_items: DEMO_ITEMS.map((item) => {
      const detail = DEMO_ITEM_DETAILS[item.id];
      return {
        id: item.id,
        restaurant_id: item.restaurantId,
        name: item.name,
        description: item.description,
        dietary: item.dietary,
        spicy: item.spicy,
        price_paise: item.pricePaise,
        packaging_paise: item.packagingPaise,
        tax_paise: item.taxPaise,
        available: item.available,
        category: detail.category,
        filling: detail.filling,
        high_protein: detail.highProtein,
      };
    }),
    campus_hubs: DEMO_CAMPUSES.flatMap((campus) => campus.hubs.map((hub) => ({ id: hub.id, name: hub.name, campus_id: campus.id }))),
  };
  const client = {
    from: (table: string) => ({
      select: () => ({ order: async () => ({ data: tables[table], error: null }) }),
    }),
    rpc: async (name: string, params: Record<string, unknown>): Promise<RpcResult> => {
      calls.push({ name, params });
      if (name === "fee_schedule") {
        return options.schedule === undefined
          ? { data: null, error: { code: "PGRST202", message: "missing" } }
          : { data: { schedulePaise: options.schedule }, error: null };
      }
      if (name === "list_slots") {
        const handler = options.slots ?? sameSlots([["13:00"]]);
        return handler({
          hubId: params.p_hub_id as string,
          restaurantId: params.p_restaurant_id as string,
          date: params.p_date as string,
        });
      }
      if (name === "record_guide_query") return { data: "5d1c2f3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d", error: null };
      return { data: null, error: { code: "XX000", message: "unexpected rpc" } };
    },
  };
  return { supabase: client as unknown as QuadSupabaseClient, calls };
}

function askAccount(
  query: string,
  client: ReturnType<typeof fakeClient>,
  options: { hubId?: string; now?: Date; env?: Record<string, string> } = {},
): Promise<GuideResponse> {
  const request: GuideRequest = { hubId: options.hubId ?? "tiss-main-gate", query, previous: null, requestId: REQUEST_ID };
  return runFoodGuide(request, {
    account: { supabase: client.supabase, userId: "user-1" },
    now: options.now ?? MORNING,
    env: options.env ?? {},
  });
}

function askDemo(query: string, options: { hubId?: string; env?: Record<string, string> } = {}): Promise<GuideResponse> {
  return runFoodGuide(
    {
      hubId: options.hubId ?? "tiss-main-gate",
      query,
      previous: null,
      requestId: REQUEST_ID,
      demo: { pools: [], cartRestaurantId: null },
    },
    { account: null, now: MORNING, env: options.env ?? {} },
  );
}

const slotCalls = (client: ReturnType<typeof fakeClient>) => client.calls.filter((call) => call.name === "list_slots");

beforeEach(() => {
  listPoolsMock.mockReset();
  listPoolsMock.mockResolvedValue({ pools: [], serverTime: MORNING.toISOString() });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

describe("time parsing", () => {
  it.each([
    ["Lunch before my lecture", { mealTime: "lunch", wantsSchedule: true, desiredTime: null }],
    ["Schedule lunch at 1 PM", { mealTime: "lunch", wantsSchedule: true, desiredTime: "13:00" }],
    ["Hostel 5 ke liye dinner", { mealTime: "dinner", wantsSchedule: false, desiredTime: null, hubId: "tiss-new-hostel-5" }],
    ["Main Campus mein 12:30 lunch", { mealTime: "lunch", wantsSchedule: true, desiredTime: "12:30", campusId: "tiss-main" }],
    ["New Campus mein evening snacks", { wantsSchedule: false, desiredTime: null, campusId: "tiss-new" }],
    ["Quadrangle ke paas chai", { mealTime: "breakfast", wantsSchedule: false, desiredTime: null }],
    ["saade 12 baje lunch", { mealTime: "lunch", wantsSchedule: true, desiredTime: "12:30" }],
    ["dedh baje", { wantsSchedule: true, desiredTime: "13:30" }],
    ["dhai baje kuch", { desiredTime: "14:30" }],
    ["₹120 ke andar lunch", { mealTime: "lunch", budgetPaise: 12000, wantsSchedule: false, desiredTime: null }],
    ["150 ke andar", { budgetPaise: 15000, wantsSchedule: false, desiredTime: null }],
    ["1pm", { wantsSchedule: true, desiredTime: "13:00" }],
    ["13:00", { wantsSchedule: true, desiredTime: "13:00" }],
    ["at 7 breakfast", { mealTime: "breakfast", wantsSchedule: true, desiredTime: "07:00" }],
    ["at 7", { wantsSchedule: true, desiredTime: "19:00" }],
    ["1:30 pm", { desiredTime: "13:30" }],
    ["12 am", { desiredTime: "00:00" }],
    ["12 baje", { desiredTime: "12:00" }],
    ["at 1", { desiredTime: "13:00" }],
    ["@ 2", { desiredTime: "14:00" }],
    ["1 baje", { desiredTime: "13:00", mealTime: null }],
    ["sawa 1", { desiredTime: "13:15" }],
    ["pauna 2", { desiredTime: "13:45" }],
    ["paune ek baje", { desiredTime: "12:45" }],
    ["subah 8 baje nashta", { desiredTime: "08:00", mealTime: "breakfast" }],
    ["dinner at 8", { desiredTime: "20:00", mealTime: "dinner" }],
    ["raat ko 11 baje", { desiredTime: "23:00", mealTime: "late" }],
    ["raat ko 2 baje kuch", { desiredTime: "02:00", mealTime: "late", wantsSchedule: false }],
    ["१:३० बजे लंच", { desiredTime: "13:30", mealTime: "lunch" }],
    ["डेढ़ बजे", { desiredTime: "13:30" }],
    ["साढ़े १२ बजे", { desiredTime: "12:30" }],
    ["क्लास से पहले लंच", { mealTime: "lunch", wantsSchedule: true, desiredTime: null }],
    ["lecture se pehle kuch", { wantsSchedule: true, desiredTime: null }],
    ["class se pehle", { wantsSchedule: true }],
  ] as const)("%s", (query, expected) => {
    expect(parse(query)).toMatchObject(expected);
  });

  it.each([
    "25:00",
    "12:75",
    "13 pm",
    "0 am",
    "at 150",
    "at 99 rs",
    "dedh sau ke andar",
    "saade teen sau tak",
    "sawa sau rs",
    "do sau tak biryani",
    "with 2 friends",
    "rs 120",
    "120/-",
  ])("does not read %s as a time", (query) => {
    expect(parse(query).desiredTime).toBeNull();
  });

  it("keeps budgets next to times", () => {
    expect(parse("150 ke andar lunch at 1 pm")).toMatchObject({ budgetPaise: 15000, desiredTime: "13:00", mealTime: "lunch" });
  });

  it("drops an old time when a new meal is named without one, and keeps it through refinements", () => {
    const first = parse("lunch at 1 pm");
    expect(mergeIntent(first, parseQuery("make it vegetarian", vocabulary))).toMatchObject({ desiredTime: "13:00" });
    expect(mergeIntent(first, parseQuery("dinner instead", vocabulary))).toMatchObject({ mealTime: "dinner", desiredTime: null });
    expect(mergeIntent(first, parseQuery("start over", vocabulary))).toEqual(DEFAULT_INTENT);
  });

  it("parses older previous intents without desiredTime and rejects impossible ones", () => {
    const { desiredTime: _time, ...legacy } = DEFAULT_INTENT;
    void _time;
    const request = parseGuideRequest({ hubId: "gate-2", query: "veg", previous: legacy, requestId: REQUEST_ID });
    expect(request.previous?.desiredTime).toBeNull();
    expect(() =>
      parseGuideRequest({ hubId: "gate-2", query: "veg", previous: { ...DEFAULT_INTENT, desiredTime: "25:00" }, requestId: REQUEST_ID }),
    ).toThrow();
    expect(
      parseGuideRequest({ hubId: "gate-2", query: "veg", previous: { ...DEFAULT_INTENT, desiredTime: "13:30" }, requestId: REQUEST_ID })
        .previous?.desiredTime,
    ).toBe("13:30");
  });

  it("adds a time chip", async () => {
    const response = await askDemo("Schedule lunch at 1 PM");
    expect(response.understood).toEqual(["Lunch", "1:00 PM", "Schedule ahead", "Main Campus · Main Gate"]);
  });
});

describe("schedule target", () => {
  const at = (iso: string) => new Date(iso);
  it("uses the named time, the meal default, or two hours ahead", () => {
    expect(scheduleTarget({ ...DEFAULT_INTENT, desiredTime: "13:00" }, MORNING)).toEqual({
      date: "2026-12-21",
      target: Date.parse("2026-12-21T13:00:00+05:30"),
    });
    expect(scheduleTarget({ ...DEFAULT_INTENT, mealTime: "dinner" }, MORNING).target).toBe(Date.parse("2026-12-21T20:00:00+05:30"));
    expect(scheduleTarget({ ...DEFAULT_INTENT, mealTime: "breakfast" }, MORNING).date).toBe("2026-12-22");
    expect(scheduleTarget({ ...DEFAULT_INTENT, wantsSchedule: true }, MORNING).target).toBe(MORNING.getTime() + 2 * 3_600_000);
  });

  it("rolls over to tomorrow when the time is past or within the lead time", () => {
    const intent = { ...DEFAULT_INTENT, desiredTime: "13:00" };
    // 12:41 in Mumbai: 19 minutes ahead is inside the 20-minute lead.
    expect(scheduleTarget(intent, at("2026-12-21T07:11:00.000Z")).date).toBe("2026-12-22");
    // 12:39 in Mumbai: 21 minutes ahead is fine.
    expect(scheduleTarget(intent, at("2026-12-21T07:09:00.000Z")).date).toBe("2026-12-21");
    // Campus date, not UTC date: 00:30 on the 22nd in Mumbai is still the 21st in UTC.
    expect(scheduleTarget(intent, at("2026-12-21T19:00:00.000Z")).date).toBe("2026-12-22");
  });
});

// ---------------------------------------------------------------------------
// Orchestrator: Zero-Wait windows
// ---------------------------------------------------------------------------

describe("zero-wait windows (account mode)", () => {
  it("offers the nearest open or limited window per recommended restaurant, at most three", async () => {
    const client = fakeClient({
      slots: sameSlots([
        ["12:00"],
        ["12:45", "full"],
        ["13:00", "expired"],
        ["13:10", "limited"],
        ["14:30"],
      ]),
    });
    const response = await askAccount("Schedule lunch at 1 PM", client);
    expect(response.intent).toMatchObject({ desiredTime: "13:00", mealTime: "lunch", wantsSchedule: true });
    expect(response.understood).toContain("1:00 PM");

    const restaurants = [...new Set(response.results.map((result) => result.restaurant.id))].slice(0, 3);
    expect(slotCalls(client).map((call) => call.params)).toEqual(
      restaurants.map((id) => ({ p_hub_id: "tiss-main-gate", p_restaurant_id: id, p_date: "2026-12-21" })),
    );
    expect(response.zeroWaitWindows).toHaveLength(3);
    for (const window of response.zeroWaitWindows) {
      expect(window).toMatchObject({
        hubId: "tiss-main-gate",
        campusId: "tiss-main",
        status: "limited",
        startsAt: new Date(Date.parse("2026-12-21T13:10:00+05:30")).toISOString(),
        desiredTime: "13:00",
        verified: true,
        simulated: true,
      });
      expect(window.id).toBe(window.slotId);
      const top = response.results.find((result) => result.restaurant.id === window.restaurantId)!;
      expect(window.restaurantName).toBe(top.restaurant.name);
      expect(window.estimatedTotalPaise).toBe(top.price.soloTotalPaise);
    }
  });

  it("sorts across restaurants by distance to the target", async () => {
    const offsets = ["12:20", "13:05", "13:40", "11:00"];
    let index = 0;
    const assigned = new Map<string, string>();
    const client = fakeClient({
      slots: ({ restaurantId, date }) => {
        if (!assigned.has(restaurantId)) assigned.set(restaurantId, offsets[index++]);
        const clock = assigned.get(restaurantId)!;
        return { data: { slots: [slot(`${restaurantId}-${clock}`, date, clock)], serverTime: "" }, error: null };
      },
    });
    const response = await askAccount("lunch", client);
    const starts = response.zeroWaitWindows.map((window) => window.startsAt);
    const expected = ["13:05", "12:20", "13:40"].map((clock) => new Date(Date.parse(`2026-12-21T${clock}:00+05:30`)).toISOString());
    expect(starts).toEqual(expected);
    expect(response.zeroWaitWindows.every((window) => window.desiredTime === null)).toBe(true);
  });

  it("uses only the results hub, never the campus the student named elsewhere", async () => {
    const other = fakeClient();
    const mismatch = await askAccount("Hostel 5 ke liye lunch", other);
    expect(mismatch.campusMismatch).not.toBeNull();
    expect(slotCalls(other).every((call) => call.params.p_hub_id === "tiss-main-gate")).toBe(true);
    expect(mismatch.zeroWaitWindows.every((window) => window.hubId === "tiss-main-gate")).toBe(true);

    const same = fakeClient();
    const moved = await askAccount("Quadrangle ke paas lunch", same);
    expect(moved.campusMismatch).toBeNull();
    expect(slotCalls(same).length).toBeGreaterThan(0);
    expect(slotCalls(same).every((call) => call.params.p_hub_id === "tiss-main-quadrangle")).toBe(true);
    expect(moved.zeroWaitWindows.every((window) => window.hubId === "tiss-main-quadrangle")).toBe(true);
  });

  it("rolls over to tomorrow when the time has passed", async () => {
    const client = fakeClient();
    // 14:00 in Mumbai.
    const response = await askAccount("lunch at 1 pm", client, { now: new Date("2026-12-21T08:30:00.000Z") });
    expect(slotCalls(client).every((call) => call.params.p_date === "2026-12-22")).toBe(true);
    expect(response.zeroWaitWindows.length).toBeGreaterThan(0);
    for (const window of response.zeroWaitWindows) {
      expect(window.startsAt).toBe(new Date(Date.parse("2026-12-22T13:00:00+05:30")).toISOString());
    }
  });

  it("offers windows only for restaurants in the budget- and diet-filtered results", async () => {
    const client = fakeClient();
    const response = await askAccount("veg lunch under ₹150 at 1 pm", client);
    const allowed = new Set(response.results.map((result) => result.restaurant.id));
    for (const call of slotCalls(client)) expect(allowed.has(call.params.p_restaurant_id as string)).toBe(true);
    for (const window of response.zeroWaitWindows) expect(allowed.has(window.restaurantId)).toBe(true);

    const none = fakeClient();
    const empty = await askAccount("lunch under ₹20", none);
    expect(empty.results).toEqual([]);
    expect(slotCalls(none)).toEqual([]);
    expect(empty.zeroWaitWindows).toEqual([]);
  });

  it("does not look up windows without a time, meal or scheduling request", async () => {
    const client = fakeClient();
    const response = await askAccount("biryani", client);
    expect(slotCalls(client)).toEqual([]);
    expect(response.zeroWaitWindows).toEqual([]);
  });

  it("tolerates failures per restaurant and logs codes only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let call = 0;
    const client = fakeClient({
      slots: (params) => {
        call += 1;
        if (call === 1) return { data: null, error: { code: "QA454", message: "Zero-Wait is off for this restaurant." } };
        if (call === 2) return { data: null, error: { code: "XX000", message: "secret detail lunch at 1 pm" } };
        return sameSlots([["13:00"]])(params);
      },
    });
    const response = await askAccount("lunch at 1 pm", client);
    expect(slotCalls(client)).toHaveLength(3);
    expect(response.zeroWaitWindows).toHaveLength(1);
    expect(response.results.length).toBeGreaterThan(0);
    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
    expect(logged).toContain("restaurant_unavailable");
    expect(logged).not.toMatch(/secret detail|lunch at 1 pm/);
  });

  it("returns no windows when Zero-Wait is unavailable everywhere", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = fakeClient({
      slots: () => ({ data: null, error: { code: "QA454", message: "Zero-Wait is not available here." } }),
    });
    const response = await askAccount("Lunch before my lecture", client);
    expect(response.zeroWaitWindows).toEqual([]);
    expect(response.results.length).toBeGreaterThan(0);
  });

  it("never calls a reservation RPC", async () => {
    const client = fakeClient();
    await askAccount("Schedule lunch at 1 PM", client);
    await askAccount("book dinner at 8", client);
    const names = new Set(client.calls.map((call) => call.name));
    expect([...names].sort()).toEqual(["fee_schedule", "list_slots", "record_guide_query"]);
  });
});

describe("zero-wait windows (demo mode)", () => {
  it("returns an empty list and leaves demo windows to the browser", async () => {
    const response = await askDemo("Schedule lunch at 1 PM");
    expect(response.intent).toMatchObject({ desiredTime: "13:00", mealTime: "lunch" });
    expect(response.zeroWaitWindows).toEqual([]);
  });

  it("does not let Sarvam set the time", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: JSON.stringify({ budgetRupees: null, terms: [], desiredTime: "13:00", mealTime: "lunch" }) },
                finish_reason: "stop",
              },
            ],
          }),
        ),
      ),
    );
    const response = await askDemo("biryani", { env: { SARVAM_API_KEY: "sk_test" } });
    expect(response.providers.sarvam).toBe("ok");
    expect(response.intent.desiredTime).toBeNull();
    expect(response.understood).not.toContain("1:00 PM");
  });
});

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

const CAMPUS_SCHEDULE = [3000, 1500, 500, 0];

function joinablePool(restaurantId: string, participants: number): Pool {
  return {
    id: `pool-${restaurantId}`,
    restaurantId,
    hubId: "tiss-main-gate",
    status: "OPEN",
    closesAt: "2026-12-21T05:00:00.000Z",
    capacity: 6,
    participants,
    joined: false,
    version: 1,
    deliveryFeePaise: 0,
    projectedFeePaise: 1500,
  };
}

describe("campus pricing", () => {
  it("prices solo, pool and group estimates with the campus fee rule in account mode", async () => {
    const client = fakeClient({ schedule: CAMPUS_SCHEDULE });
    listPoolsMock.mockResolvedValue({ pools: [joinablePool("midnight-biryani", 1)], serverTime: MORNING.toISOString() });
    const response = await askAccount("biryani", client);
    expect(client.calls.filter((call) => call.name === "fee_schedule")).toEqual([
      { name: "fee_schedule", params: { p_hub_id: "tiss-main-gate" } },
    ]);
    expect(response.results.length).toBeGreaterThan(0);
    for (const result of response.results) {
      const item = DEMO_ITEMS.find((candidate) => candidate.id === result.itemId)!;
      expect(result.price.soloDeliveryPaise).toBe(3000);
      expect(result.price.soloTotalPaise).toBe(item.pricePaise + item.packagingPaise + item.taxPaise + 3000);
    }
    const pooled = response.results.find((result) => result.pool);
    expect(pooled).toBeDefined();
    expect(pooled!.pool).toMatchObject({ pooledDeliveryPaise: 1500, estimatedSavingsPaise: 1500 });
    expect(pooled!.reasons).toContain("Join 1 other in a pool: ₹15 delivery instead of ₹30");

    const group = await askAccount("biryani with my roommate", fakeClient({ schedule: CAMPUS_SCHEDULE }));
    for (const result of group.results.filter((entry) => !entry.pool)) {
      expect(result.group).toMatchObject({ size: 2, deliveryPaise: 1500, estimatedSavingsPaise: 1500 });
    }
  });

  it("uses the campus fee rule for window estimates", async () => {
    const response = await askAccount("lunch at 1 pm", fakeClient({ schedule: CAMPUS_SCHEDULE }));
    expect(response.zeroWaitWindows.length).toBeGreaterThan(0);
    for (const window of response.zeroWaitWindows) {
      const top = response.results.find((result) => result.restaurant.id === window.restaurantId)!;
      expect(top.price.soloDeliveryPaise).toBe(3000);
      expect(window.estimatedTotalPaise).toBe(top.price.soloTotalPaise);
    }
  });

  it("falls back to the default schedule when the campus rule is unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await askAccount("biryani", fakeClient());
    for (const result of response.results) expect(result.price.soloDeliveryPaise).toBe(4000);
  });

  it("keeps the default schedule in demo mode", async () => {
    const response = await askDemo("biryani");
    for (const result of response.results) expect(result.price.soloDeliveryPaise).toBe(4000);
    const pooled = await runFoodGuide(
      {
        hubId: "tiss-main-gate",
        query: "biryani",
        previous: null,
        requestId: REQUEST_ID,
        demo: {
          pools: [
            {
              id: "demo-pool",
              restaurantId: "midnight-biryani",
              hubId: "tiss-main-gate",
              status: "OPEN",
              participants: 1,
              capacity: 6,
              closesAt: "2026-12-21T05:00:00.000Z",
              joined: false,
            },
          ],
          cartRestaurantId: null,
        },
      },
      { account: null, now: MORNING, env: {} },
    );
    const withPool = pooled.results.find((result) => result.pool)!;
    expect(withPool.pool).toMatchObject({ pooledDeliveryPaise: 2000 });
    expect(withPool.reasons).toContain("Join 1 other in a pool: ₹20 delivery instead of ₹40");
  });
});
