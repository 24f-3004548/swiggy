import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Food Guide and analytics route contracts with a fake Supabase client.
 * Aggregation, RLS and admin checks are proven by
 * supabase/tests/database/food_guide_analytics.test.sql against local Supabase.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as analyticsRoute } from "../../../src/app/api/admin/analytics/route";
import { POST as eventsRoute } from "../../../src/app/api/food-guide/events/route";
import { POST as guideRoute, searchLimit } from "../../../src/app/api/food-guide/route";
import { GET as suggestionsRoute } from "../../../src/app/api/food-guide/suggestions/route";
import { OPERATIONS_METRIC_KEYS, syntheticAnalytics } from "../../../src/lib/analytics/repository";
import { METRIC_DEFINITIONS } from "../../../src/lib/analytics/definitions";

const ORIGIN = "http://localhost:3000";
const QUERY_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";

function request(path: string, init: { method?: string; body?: unknown; ip?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json", "x-forwarded-for": init.ip ?? "10.0.0.1" });
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function signedIn(rpc: { data: unknown; error: unknown }, appMetadata: Record<string, unknown> = {}) {
  return {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "a0000000-0000-4000-8000-00000000000a", app_metadata: appMetadata } },
        error: null,
      })),
    },
    rpc: vi.fn(async () => rpc),
  };
}

const read = async (response: Response) => ({
  status: response.status,
  body: response.status === 204 ? null : await response.json(),
});

beforeEach(() => createClient.mockReset());

describe("POST /api/food-guide", () => {
  const body = { hubId: "gate-2", query: "biryani", previous: null, requestId: QUERY_ID };

  it("works with no Supabase configuration", async () => {
    createClient.mockResolvedValue(null);
    const { status, body: response } = await read(await guideRoute(request("/api/food-guide", { method: "POST", body, ip: "1.1.1.1" })));
    expect(status).toBe(200);
    expect(response.provenance).toEqual({ intent: "rules", catalog: "demo", pools: "none" });
    expect(response.results.length).toBeGreaterThan(0);
  });

  it.each([
    ["an empty query", { ...body, query: "   " }],
    ["a long query", { ...body, query: "x".repeat(201) }],
    ["a missing request ID", { ...body, requestId: "nope" }],
    ["extra fields", { ...body, prices: { "masala-dosa": 1 } }],
    ["a malformed previous intent", { ...body, previous: { budgetPaise: -5 } }],
    ["oversized demo hints", { ...body, demo: { pools: Array.from({ length: 21 }, () => ({})), cartRestaurantId: null } }],
  ])("rejects %s", async (_label, payload) => {
    createClient.mockResolvedValue(null);
    expect((await read(await guideRoute(request("/api/food-guide", { method: "POST", body: payload, ip: "2.2.2.2" })))).status).toBe(400);
  });

  it("rejects unknown hubs", async () => {
    createClient.mockResolvedValue(null);
    const response = await read(await guideRoute(request("/api/food-guide", { method: "POST", body: { ...body, hubId: "gate-9" }, ip: "3.3.3.3" })));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_hub" } } });
  });

  it("rate limits each client", async () => {
    createClient.mockResolvedValue(null);
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push((await guideRoute(request("/api/food-guide", { method: "POST", body, ip: "9.9.9.9" }))).status);
    }
    expect(statuses.slice(0, 20).every((code) => code === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect((await guideRoute(request("/api/food-guide", { method: "POST", body, ip: "8.8.8.8" }))).status).toBe(200);
  });

  it("bounds the configurable limit", () => {
    expect(searchLimit({})).toBe(20);
    expect(searchLimit({ FOOD_GUIDE_RATE_LIMIT_PER_MINUTE: "500" })).toBe(500);
    for (const bad of ["0", "-1", "abc", "1.5", "100000"]) {
      expect(searchLimit({ FOOD_GUIDE_RATE_LIMIT_PER_MINUTE: bad })).toBe(20);
    }
  });
});

describe("GET /api/food-guide/suggestions", () => {
  it("returns starter prompts for a known hub", async () => {
    const { status, body } = await read(await suggestionsRoute(request("/api/food-guide/suggestions?hubId=gate-2")));
    expect(status).toBe(200);
    expect(body.suggestions.length).toBeGreaterThanOrEqual(4);
    expect((await suggestionsRoute(request("/api/food-guide/suggestions?hubId=gate-9"))).status).toBe(404);
    expect((await suggestionsRoute(request("/api/food-guide/suggestions"))).status).toBe(400);
  });
});

describe("POST /api/food-guide/events", () => {
  const event = { queryId: QUERY_ID, action: "add_to_cart", itemId: "masala-dosa" };

  it("accepts and discards events in demo mode", async () => {
    createClient.mockResolvedValue(null);
    expect((await read(await eventsRoute(request("/api/food-guide/events", { method: "POST", body: event })))).status).toBe(204);
  });

  it("records signed-in events and maps an unknown search to 404", async () => {
    const client = signedIn({ data: null, error: null });
    createClient.mockResolvedValue(client);
    expect((await eventsRoute(request("/api/food-guide/events", { method: "POST", body: event }))).status).toBe(204);
    expect(client.rpc).toHaveBeenCalledWith("record_guide_event", {
      p_query_id: QUERY_ID,
      p_action: "add_to_cart",
      p_item_id: "masala-dosa",
    });
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA441", message: "x" } }));
    expect(await read(await eventsRoute(request("/api/food-guide/events", { method: "POST", body: event })))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_query" } },
    });
  });

  it("rejects unknown actions", async () => {
    createClient.mockResolvedValue(null);
    const response = await eventsRoute(request("/api/food-guide/events", { method: "POST", body: { ...event, action: "place_order" } }));
    expect(response.status).toBe(400);
  });
});

describe("GET /api/admin/analytics", () => {
  it("serves the labelled synthetic dataset to anyone", async () => {
    createClient.mockResolvedValue(null);
    const { status, body } = await read(await analyticsRoute(request("/api/admin/analytics?dataset=synthetic&range=30d")));
    expect(status).toBe(200);
    expect(body).toMatchObject({ dataset: "synthetic", range: "30d", suppressedBelow: 3 });
    expect(body.series).toHaveLength(30);
  });

  it("needs accounts, sign-in and the admin role for observed data", async () => {
    createClient.mockResolvedValue(null);
    expect((await analyticsRoute(request("/api/admin/analytics?dataset=observed"))).status).toBe(503);

    createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) } });
    expect((await analyticsRoute(request("/api/admin/analytics?dataset=observed"))).status).toBe(401);

    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "x" } }));
    expect(await read(await analyticsRoute(request("/api/admin/analytics?dataset=observed")))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
  });

  const OPERATIONS_KEYS: string[] = [...OPERATIONS_METRIC_KEYS];
  const campusValues = Object.fromEntries(
    Object.keys(METRIC_DEFINITIONS)
      .filter((key) => !OPERATIONS_KEYS.includes(key))
      .map((key) => [key, null]),
  );
  const operationsValues = Object.fromEntries(OPERATIONS_KEYS.map((key) => [key, null]));

  /** Answers campus_analytics and operations_analytics separately, as the database does. */
  function analyticsClient(
    campus: { data: unknown; error: unknown },
    operations: { data: unknown; error: unknown },
  ) {
    const client = signedIn({ data: null, error: null }, { role: "admin" });
    client.rpc = vi.fn(async (name: string) => {
      if (name === "campus_analytics") return campus;
      if (name === "operations_analytics") return operations;
      throw new Error(`unexpected rpc ${name}`);
    }) as unknown as typeof client.rpc;
    return client;
  }

  it("adds definitions and kinds to observed values", async () => {
    const client = analyticsClient(
      {
        data: { ...campusValues, completedPooledOrders: 4, poolCompletionRate: "62.5", series: [], restaurants: [], hubs: [] },
        error: null,
      },
      { data: operationsValues, error: null },
    );
    createClient.mockResolvedValue(client);
    const { status, body } = await read(await analyticsRoute(request("/api/admin/analytics?range=all")));
    expect(status).toBe(200);
    expect(body.metrics.completedPooledOrders).toMatchObject({ value: 4, kind: "observed", unit: "count" });
    expect(body.metrics.poolCompletionRate.value).toBe(62.5);
    expect(body.metrics.estimatedSavingsPaise.kind).toBe("estimate");
    expect(body.metrics.averageFillSeconds.value).toBeNull();
    expect(client.rpc).toHaveBeenCalledWith("campus_analytics", { p_range: "all" });
    expect(client.rpc).toHaveBeenCalledWith("operations_analytics", { p_range: "all" });
  });

  it("merges the operations metrics with their definitions", async () => {
    createClient.mockResolvedValue(
      analyticsClient(
        { data: { ...campusValues, series: [], restaurants: [], hubs: [] }, error: null },
        {
          data: {
            ...operationsValues,
            scheduledWindows: 12,
            scheduledPunctualityRate: "91.7",
            reservationsCreated: 40,
            reservationCancellationRate: 5,
            routineParticipants: null,
            socialEventJoins: 7,
            operationalIssues: 2,
            safetyReports: 1,
            vendorDelayedWindows: 1,
            checkoutFailures: 3,
          },
          error: null,
        },
      ),
    );
    const { status, body } = await read(await analyticsRoute(request("/api/admin/analytics?range=7d")));
    expect(status).toBe(200);
    expect(Object.keys(body.metrics).sort()).toEqual(Object.keys(METRIC_DEFINITIONS).sort());
    expect(body.metrics.scheduledWindows).toMatchObject({ value: 12, kind: "observed", unit: "count" });
    expect(body.metrics.scheduledPunctualityRate).toMatchObject({ value: 91.7, kind: "observed", unit: "percent" });
    expect(body.metrics.reservationCancellationRate).toMatchObject({ value: 5, unit: "percent" });
    expect(body.metrics.routineParticipants).toMatchObject({ value: null, unit: "students" });
    expect(body.metrics.checkoutFailures.value).toBe(3);
    expect(body.metrics.scheduledPunctualityRate.definition).toMatch(/no recorded delay/);
  });

  it("maps an operations_analytics refusal to 403 even when campus analytics succeeds", async () => {
    createClient.mockResolvedValue(
      analyticsClient(
        { data: { ...campusValues, series: [], restaurants: [], hubs: [] }, error: null },
        { data: null, error: { code: "QA403", message: "x" } },
      ),
    );
    expect(await read(await analyticsRoute(request("/api/admin/analytics")))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
  });

  it("hides unexpected operations errors", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    createClient.mockResolvedValue(
      analyticsClient(
        { data: { ...campusValues, series: [], restaurants: [], hubs: [] }, error: null },
        { data: null, error: { code: "42P01", message: "relation missing" } },
      ),
    );
    const response = await read(await analyticsRoute(request("/api/admin/analytics")));
    expect(response).toMatchObject({ status: 500, body: { error: { code: "internal_error" } } });
    expect(JSON.stringify(response.body)).not.toMatch(/relation/);
    spy.mockRestore();
  });

  it("validates range and dataset", async () => {
    createClient.mockResolvedValue(null);
    expect((await analyticsRoute(request("/api/admin/analytics?range=1y"))).status).toBe(400);
    expect((await analyticsRoute(request("/api/admin/analytics?dataset=raw"))).status).toBe(400);
  });
});

describe("synthetic analytics", () => {
  it("is deterministic for a day and has every metric", () => {
    const at = new Date("2026-12-21T10:00:00Z");
    expect(syntheticAnalytics("7d", at)).toEqual(syntheticAnalytics("7d", at));
    expect(Object.keys(syntheticAnalytics("7d", at).metrics).sort()).toEqual(Object.keys(METRIC_DEFINITIONS).sort());
  });

  it("contains no student-level data", () => {
    const text = JSON.stringify(syntheticAnalytics("all"));
    expect(text).not.toMatch(/user|email|pickup|code|query"/i);
  });

  it("includes labelled synthetic operations metrics", () => {
    const result = syntheticAnalytics("30d", new Date("2026-12-21T10:00:00Z"));
    expect(result.dataset).toBe("synthetic");
    for (const key of OPERATIONS_METRIC_KEYS) {
      expect(result.metrics[key].kind).toBe("observed");
      expect(typeof result.metrics[key].value).toBe("number");
    }
    expect(result.metrics.scheduledPunctualityRate.value).toBeGreaterThanOrEqual(0);
    expect(result.metrics.scheduledPunctualityRate.value).toBeLessThanOrEqual(100);
  });

  it("states what every operations metric counts", () => {
    for (const key of OPERATIONS_METRIC_KEYS) {
      expect(METRIC_DEFINITIONS[key].definition.length).toBeGreaterThan(40);
    }
    expect(METRIC_DEFINITIONS.routineParticipants.definition).toMatch(/fewer than 3/);
  });

  it("labels the savings as an illustrative estimate", () => {
    expect(METRIC_DEFINITIONS.estimatedSavingsPaise).toMatchObject({ kind: "estimate" });
    expect(METRIC_DEFINITIONS.estimatedSavingsPaise.definition).toMatch(/illustrative/);
  });
});
