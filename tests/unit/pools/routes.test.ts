import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Pool route contracts with a fake Supabase client. Membership transactions,
 * RLS and races are proven by supabase/tests/database/pools.test.sql and
 * supabase/scripts/pools-smoke.mjs against local Supabase.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as listRoute, POST as createRoute } from "../../../src/app/api/pools/route";
import { GET as getRoute } from "../../../src/app/api/pools/[id]/route";
import { POST as joinRoute } from "../../../src/app/api/pools/[id]/join/route";
import { POST as leaveRoute } from "../../../src/app/api/pools/[id]/leave/route";
import { GET as pulseRoute } from "../../../src/app/api/pulse/route";

const ORIGIN = "http://localhost:3000";
const POOL_ID = "6f1d1b8e-3c4a-4a51-9a0e-1d2b3c4d5e6f";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const SERVER_TIME = "2026-12-21T10:00:00.000Z";

const row = {
  id: POOL_ID,
  restaurantId: "midnight-biryani",
  hubId: "gate-2",
  status: "OPEN",
  closesAt: "2026-12-21T10:10:00.000Z",
  capacity: 4,
  participants: 2,
  joined: false,
  version: 2,
  canJoin: true,
};

type Result = { data: unknown; error: unknown };

function fakeClient(options: { user?: boolean; rpc?: Result; tables?: Record<string, Result> }) {
  const builder = (result: Result) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "gte", "order", "limit"]) chain[method] = () => chain;
    chain.maybeSingle = async () => result;
    chain.then = (resolve: (value: Result) => unknown) => resolve(result);
    return chain;
  };
  return {
    auth: {
      getUser: vi.fn(async () =>
        options.user === false
          ? { data: { user: null }, error: { message: "no session" } }
          : { data: { user: { id: "a0000000-0000-4000-8000-00000000000a" } }, error: null },
      ),
    },
    rpc: vi.fn(async () => options.rpc ?? { data: { pool: row, serverTime: SERVER_TIME }, error: null }),
    from: vi.fn((table: string) => builder(options.tables?.[table] ?? { data: null, error: null })),
  };
}

function request(path: string, init: { method?: string; body?: unknown; origin?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (init.origin) headers.set("origin", init.origin);
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const params = (id = POOL_ID) => ({ params: Promise.resolve({ id }) });

async function read(response: Response) {
  return { status: response.status, body: await response.json() };
}

const createBody = {
  restaurantId: "midnight-biryani",
  hubId: "gate-2",
  capacity: 4,
  durationMinutes: 10,
  requestId: REQUEST_ID,
};

beforeEach(() => createClient.mockReset());

describe("pools without accounts", () => {
  it("returns 503 so the browser uses its demo simulation", async () => {
    createClient.mockResolvedValue(null);
    for (const response of [
      await listRoute(request("/api/pools?hubId=gate-2")),
      await getRoute(request(`/api/pools/${POOL_ID}`), params()),
      await createRoute(request("/api/pools", { method: "POST", body: createBody })),
      await joinRoute(request(`/api/pools/${POOL_ID}/join`, { method: "POST", body: { version: 1, requestId: REQUEST_ID } }), params()),
      await pulseRoute(request("/api/pulse?hubId=gate-2")),
    ]) {
      expect(await read(response)).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
    }
  });

  it("returns 401 when signed out", async () => {
    createClient.mockResolvedValue(fakeClient({ user: false }));
    expect((await read(await listRoute(request("/api/pools?hubId=gate-2")))).status).toBe(401);
    expect((await read(await pulseRoute(request("/api/pulse?hubId=gate-2")))).status).toBe(401);
  });
});

describe("pool reads", () => {
  it("adds fee estimates and drops internal fields", async () => {
    createClient.mockResolvedValue(
      fakeClient({ rpc: { data: { pools: [row], serverTime: SERVER_TIME }, error: null } }),
    );
    const { status, body } = await read(await listRoute(request("/api/pools?hubId=gate-2")));
    expect(status).toBe(200);
    expect(body).toEqual({
      pools: [
        {
          id: POOL_ID,
          restaurantId: "midnight-biryani",
          hubId: "gate-2",
          status: "OPEN",
          closesAt: "2026-12-21T10:10:00.000Z",
          capacity: 4,
          participants: 2,
          joined: false,
          version: 2,
          deliveryFeePaise: 2000,
          projectedFeePaise: 1000,
          simulated: false,
        },
      ],
      serverTime: SERVER_TIME,
    });
  });

  it("hides the projection when the viewer cannot join", async () => {
    createClient.mockResolvedValue(
      fakeClient({ rpc: { data: { pool: { ...row, joined: true, canJoin: false }, serverTime: SERVER_TIME }, error: null } }),
    );
    const { body } = await read(await getRoute(request(`/api/pools/${POOL_ID}`), params()));
    expect(body.pool).toMatchObject({ joined: true, deliveryFeePaise: 2000, projectedFeePaise: null });
    expect(body.pool).not.toHaveProperty("canJoin");
  });

  it("validates hub and pool IDs", async () => {
    const client = fakeClient({});
    createClient.mockResolvedValue(client);
    expect((await read(await listRoute(request("/api/pools")))).status).toBe(400);
    expect(await read(await getRoute(request("/api/pools/nope"), params("nope")))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_pool" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("pool writes", () => {
  it("passes only validated fields to create_pool; identity comes from the session", async () => {
    const client = fakeClient({});
    createClient.mockResolvedValue(client);
    await createRoute(request("/api/pools", { method: "POST", body: createBody }));
    expect(client.rpc).toHaveBeenCalledWith("create_pool", {
      p_restaurant_id: "midnight-biryani",
      p_hub_id: "gate-2",
      p_capacity: 4,
      p_duration_minutes: 10,
      p_request_id: REQUEST_ID,
    });
  });

  it("rejects tampered or malformed bodies without calling the database", async () => {
    const client = fakeClient({});
    createClient.mockResolvedValue(client);
    for (const body of [
      { ...createBody, capacity: 12 },
      { ...createBody, participants: 8 },
      { ...createBody, requestId: "retry-1" },
    ]) {
      expect((await read(await createRoute(request("/api/pools", { method: "POST", body })))).status).toBe(400);
    }
    for (const body of [{ version: 1 }, { version: 1, requestId: REQUEST_ID, userId: "x" }]) {
      const response = await joinRoute(request(`/api/pools/${POOL_ID}/join`, { method: "POST", body }), params());
      expect((await read(response)).status).toBe(400);
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects cross-site membership changes", async () => {
    const client = fakeClient({});
    createClient.mockResolvedValue(client);
    const response = await leaveRoute(
      request(`/api/pools/${POOL_ID}/leave`, {
        method: "POST",
        body: { version: 1, requestId: REQUEST_ID },
        origin: "https://evil.example",
      }),
      params(),
    );
    expect((await read(response)).status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("routes join and leave to their functions", async () => {
    const client = fakeClient({});
    createClient.mockResolvedValue(client);
    const body = { version: 2, requestId: REQUEST_ID };
    await joinRoute(request(`/api/pools/${POOL_ID}/join`, { method: "POST", body }), params());
    await leaveRoute(request(`/api/pools/${POOL_ID}/leave`, { method: "POST", body }), params());
    const args = { p_pool_id: POOL_ID, p_version: 2, p_request_id: REQUEST_ID };
    // Responses are priced with the hub's fee schedule.
    expect((client.rpc.mock.calls as unknown as [string, unknown][]).filter(([name]) => name !== "fee_schedule")).toEqual([
      ["join_pool", args],
      ["leave_pool", args],
    ]);
  });

  it.each([
    ["QA409", 409, "stale_version"],
    ["QA430", 409, "pool_full"],
    ["QA431", 409, "pool_closed"],
    ["QA432", 409, "membership_conflict"],
    ["QA425", 409, "cart_conflict"],
    ["QA433", 409, "request_conflict"],
    ["QA405", 404, "unknown_pool"],
    ["QA406", 404, "unknown_restaurant"],
    ["QA423", 422, "hub_not_served"],
    ["40P01", 500, "internal_error"],
  ])("maps %s to %i %s without leaking details", async (code, status, apiCode) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    createClient.mockResolvedValue(fakeClient({ rpc: { data: null, error: { code, message: "secret detail" } } }));
    const response = await read(
      await joinRoute(
        request(`/api/pools/${POOL_ID}/join`, { method: "POST", body: { version: 1, requestId: REQUEST_ID } }),
        params(),
      ),
    );
    expect(response).toMatchObject({ status, body: { error: { code: apiCode } } });
    expect(JSON.stringify(response.body)).not.toContain("secret detail");
  });
});

describe("pulse", () => {
  it("returns aggregate events and rejects unknown hubs", async () => {
    createClient.mockResolvedValue(
      fakeClient({
        tables: {
          campus_hubs: { data: { id: "gate-2" }, error: null },
          pulse_events: {
            data: [
              {
                id: "e1",
                restaurant_id: "campus-dosa-co",
                hub_id: "gate-2",
                participants: 3,
                occurred_at: "2026-12-21 09:58:00+00",
              },
            ],
            error: null,
          },
        },
      }),
    );
    expect((await read(await pulseRoute(request("/api/pulse?hubId=gate-2")))).body).toEqual({
      events: [
        {
          id: "e1",
          restaurantId: "campus-dosa-co",
          hubId: "gate-2",
          participants: 3,
          occurredAt: "2026-12-21T09:58:00.000Z",
        },
      ],
    });

    createClient.mockResolvedValue(fakeClient({ tables: { campus_hubs: { data: null, error: null } } }));
    expect((await read(await pulseRoute(request("/api/pulse?hubId=gate-9")))).status).toBe(404);
  });
});
