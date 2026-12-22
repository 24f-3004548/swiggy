import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Vendor route contracts with a fake Supabase client. Restaurant scope,
 * forward-only transitions and refunds are proven by the database tests.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as overviewRoute } from "../../../src/app/api/vendor/overview/route";
import { GET as menuRoute } from "../../../src/app/api/vendor/menu/route";
import { PATCH as availabilityRoute } from "../../../src/app/api/vendor/menu/[itemId]/route";
import { GET as ordersRoute } from "../../../src/app/api/vendor/orders/route";
import { PATCH as statusRoute } from "../../../src/app/api/vendor/orders/[id]/route";
import { POST as unavailableRoute } from "../../../src/app/api/vendor/orders/[id]/unavailable/route";
import { GET as demandRoute } from "../../../src/app/api/vendor/demand/route";

const ORIGIN = "http://localhost:3000";
const BATCH = "6f1d1b8e-3c4a-4a51-9a0e-1d2b3c4d5e6f";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const ITEM = "chicken-dum-biryani";

type Result = { data: unknown; error: unknown };

function fakeClient(rpc: Result = { data: { ok: true }, error: null }) {
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "a0000000-0000-4000-8000-00000000000a" } }, error: null })),
    },
    rpc: vi.fn(async () => rpc),
  };
}

function request(path: string, init: { method?: string; body?: unknown; origin?: string | null } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  const method = init.method ?? "GET";
  const origin = init.origin === undefined ? (method === "GET" ? null : ORIGIN) : init.origin;
  if (origin) headers.set("origin", origin);
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const read = async (response: Response) => ({ status: response.status, body: await response.json() });
const batchParams = (id = BATCH) => ({ params: Promise.resolve({ id }) });
const itemParams = (itemId = ITEM) => ({ params: Promise.resolve({ itemId }) });
const setStatus = (body: unknown, id = BATCH, origin?: string | null) =>
  statusRoute(request(`/api/vendor/orders/${id}`, { method: "PATCH", body, origin }), batchParams(id));
const unavailable = (body: unknown, id = BATCH) =>
  unavailableRoute(request(`/api/vendor/orders/${id}/unavailable`, { method: "POST", body }), batchParams(id));
const availability = (body: unknown, itemId = ITEM) =>
  availabilityRoute(request(`/api/vendor/menu/${itemId}`, { method: "PATCH", body }), itemParams(itemId));

beforeEach(() => createClient.mockReset());

describe("without accounts or sign-in", () => {
  it("returns 503 without Supabase", async () => {
    createClient.mockResolvedValue(null);
    for (const response of [
      await overviewRoute(request("/api/vendor/overview")),
      await ordersRoute(request("/api/vendor/orders")),
      await setStatus({ status: "accepted", version: 1, requestId: REQUEST_ID }),
    ]) {
      expect(await read(response)).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
    }
  });

  it("returns 401 when signed out", async () => {
    createClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: null }, error: { message: "none" } }) },
    });
    expect((await read(await menuRoute(request("/api/vendor/menu")))).status).toBe(401);
    expect((await read(await availability({ available: false, version: 1, requestId: REQUEST_ID }))).status).toBe(401);
  });
});

describe("vendor reads", () => {
  it("passes a null restaurant by default", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    await overviewRoute(request("/api/vendor/overview"));
    await menuRoute(request("/api/vendor/menu"));
    await ordersRoute(request("/api/vendor/orders"));
    await demandRoute(request("/api/vendor/demand"));
    expect(client.rpc.mock.calls).toEqual([
      ["vendor_overview", { p_restaurant_id: null }],
      ["vendor_menu", { p_restaurant_id: null }],
      ["vendor_orders", { p_restaurant_id: null }],
      ["vendor_demand", { p_restaurant_id: null }],
    ]);
  });

  it("passes the restaurantId query through", async () => {
    const client = fakeClient({ data: { batches: [], serverTime: "2026-12-22T10:00:00.000Z" }, error: null });
    createClient.mockResolvedValue(client);
    const q = "?restaurantId=biryani-house";
    await overviewRoute(request(`/api/vendor/overview${q}`));
    await menuRoute(request(`/api/vendor/menu${q}`));
    const orders = await read(await ordersRoute(request(`/api/vendor/orders${q}`)));
    await demandRoute(request(`/api/vendor/demand${q}`));
    expect(orders).toEqual({ status: 200, body: { batches: [], serverTime: "2026-12-22T10:00:00.000Z" } });
    expect(client.rpc.mock.calls.map((call) => (call as unknown[])[1])).toEqual(Array(4).fill({ p_restaurant_id: "biryani-house" }));
  });

  it("rejects a malformed restaurantId before the database", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    expect((await read(await menuRoute(request("/api/vendor/menu?restaurantId=Bad%20Id")))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("returns 403 for accounts without the vendor role", async () => {
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: "QA403", message: "Vendors only." } }));
    expect(await read(await overviewRoute(request("/api/vendor/overview")))).toEqual({
      status: 403,
      body: { error: { code: "forbidden", message: "Vendors only." } },
    });
  });
});

describe("vendor writes", () => {
  it("passes exact RPC parameters", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    await availability({ available: false, version: 3, requestId: REQUEST_ID });
    await setStatus({ status: "preparing", version: 2, requestId: REQUEST_ID });
    await unavailable({ itemId: ITEM, version: 5, requestId: REQUEST_ID });
    expect(client.rpc.mock.calls).toEqual([
      ["vendor_set_availability", { p_item_id: ITEM, p_available: false, p_version: 3, p_request_id: REQUEST_ID }],
      ["vendor_set_batch_status", { p_batch_id: BATCH, p_status: "preparing", p_version: 2, p_request_id: REQUEST_ID }],
      ["vendor_mark_unavailable", { p_batch_id: BATCH, p_item_id: ITEM, p_version: 5, p_request_id: REQUEST_ID }],
    ]);
  });

  it("returns the database result", async () => {
    const result = { batch: { id: BATCH }, item: { id: ITEM, available: false }, studentsToReconfirm: null };
    createClient.mockResolvedValue(fakeClient({ data: result, error: null }));
    expect(await read(await unavailable({ itemId: ITEM, version: 5, requestId: REQUEST_ID }))).toEqual({
      status: 200,
      body: result,
    });
  });

  it("rejects malformed bodies before the database", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    for (const response of [
      await availability({ available: "no", version: 1, requestId: REQUEST_ID }),
      await availability({ available: true, version: 0, requestId: REQUEST_ID }),
      await availability({ available: true, version: 1, requestId: REQUEST_ID, pricePaise: 1 }),
      await setStatus({ status: "dispatched", version: 1, requestId: REQUEST_ID }),
      await setStatus({ status: "accepted", version: 1.5, requestId: REQUEST_ID }),
      await setStatus({ status: "accepted", version: 1 }),
      await unavailable({ itemId: "Bad Item", version: 1, requestId: REQUEST_ID }),
      await unavailable({ itemId: ITEM, version: 1, requestId: REQUEST_ID, refundPaise: 100 }),
    ]) {
      expect(await read(response)).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps malformed ids to unknown batch and unknown item", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    for (const response of [
      await setStatus({ status: "accepted", version: 1, requestId: REQUEST_ID }, "batch-1"),
      await unavailable({ itemId: ITEM, version: 1, requestId: REQUEST_ID }, "batch-1"),
    ]) {
      expect(await read(response)).toMatchObject({ status: 404, body: { error: { code: "unknown_batch" } } });
    }
    expect(await read(await availability({ available: true, version: 1, requestId: REQUEST_ID }, "Bad_Item"))).toMatchObject({
      status: 422,
      body: { error: { code: "unknown_item" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects cross-site requests", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    const response = await setStatus({ status: "accepted", version: 1, requestId: REQUEST_ID }, BATCH, "https://evil.example");
    expect(await read(response)).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["QA403", 403, "forbidden"],
    ["QA485", 404, "unknown_batch"],
    ["QA486", 409, "invalid_transition"],
    ["QA409", 409, "stale_version"],
    ["QA421", 422, "unknown_item"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: sqlstate, message: "Safe copy." } }));
    expect(await read(await setStatus({ status: "accepted", version: 1, requestId: REQUEST_ID }))).toEqual({
      status,
      body: { error: { code, message: "Safe copy." } },
    });
  });
});
