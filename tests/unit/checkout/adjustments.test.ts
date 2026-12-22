import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Student acknowledgement of items removed after payment. */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { POST as acknowledgeRoute } from "../../../src/app/api/orders/[id]/adjustments/acknowledge/route";

const ORIGIN = "http://localhost:3000";
const ID = "6f1d1b8e-3c4a-4a51-9a0e-1d2b3c4d5e6f";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const SERVER_TIME = "2026-12-22T10:00:00.000Z";
const order = {
  id: ID,
  status: "AT_HUB",
  pickupAttemptsRemaining: 5,
  pickupCode: "482915",
  adjustments: [
    { itemId: "raita", name: "Raita", refundPaise: 4000, createdAt: SERVER_TIME, acknowledged: true },
  ],
  refundedPaise: 4000,
};

type Result = { data: unknown; error: unknown };

function fakeClient(rpc: Result = { data: { order, serverTime: SERVER_TIME }, error: null }) {
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "a0000000-0000-4000-8000-00000000000a" } }, error: null })),
    },
    rpc: vi.fn(async () => rpc),
  };
}

function acknowledge(body?: unknown, init: { id?: string; origin?: string | null } = {}) {
  const id = init.id ?? ID;
  const headers = new Headers({ "content-type": "application/json" });
  const origin = init.origin === undefined ? ORIGIN : init.origin;
  if (origin) headers.set("origin", origin);
  const req = new NextRequest(`${ORIGIN}/api/orders/${id}/adjustments/acknowledge`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return acknowledgeRoute(req, { params: Promise.resolve({ id }) });
}

const read = async (response: Response) => ({ status: response.status, body: await response.json() });

beforeEach(() => createClient.mockReset());

describe("acknowledge order adjustments", () => {
  it("returns 503 without Supabase and 401 when signed out", async () => {
    createClient.mockResolvedValue(null);
    expect((await read(await acknowledge({}))).status).toBe(503);
    createClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: null }, error: { message: "none" } }) },
    });
    expect((await read(await acknowledge({}))).status).toBe(401);
  });

  it("accepts an empty object, a request id or no body", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    for (const body of [{}, { requestId: REQUEST_ID }, undefined]) {
      expect(await read(await acknowledge(body))).toEqual({ status: 200, body: { order, serverTime: SERVER_TIME } });
    }
    expect(client.rpc.mock.calls).toEqual(Array(3).fill(["acknowledge_order_adjustments", { p_order_id: ID }]));
  });

  it("strips the internal outcome", async () => {
    createClient.mockResolvedValue(fakeClient({ data: { order, serverTime: SERVER_TIME, outcome: "ok" }, error: null }));
    expect((await read(await acknowledge({}))).body).toEqual({ order, serverTime: SERVER_TIME });
  });

  it("rejects malformed bodies, unknown ids and cross-site requests before the database", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    expect((await read(await acknowledge({ requestId: "nope" }))).status).toBe(400);
    expect((await read(await acknowledge({ requestId: REQUEST_ID, itemId: "raita" }))).status).toBe(400);
    expect(await read(await acknowledge({}, { id: "order-1" }))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_order" } },
    });
    expect(await read(await acknowledge({}, { origin: "https://evil.example" }))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps an order outside the viewer's account to 404", async () => {
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: "QA408", message: "Unknown order." } }));
    expect(await read(await acknowledge({}))).toMatchObject({ status: 404, body: { error: { code: "unknown_order" } } });
  });
});
