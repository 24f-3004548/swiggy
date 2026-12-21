import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Checkout and order route contracts with a fake Supabase client. Amount
 * computation, RLS and the lifecycle are proven by
 * supabase/tests/database/checkout.test.sql and the smoke and cross-check scripts.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as getCheckoutRoute } from "../../../src/app/api/pools/[id]/checkout/route";
import { PUT as splitRoute } from "../../../src/app/api/pools/[id]/checkout/split/route";
import { PUT as sharedRoute } from "../../../src/app/api/pools/[id]/checkout/shared/route";
import { POST as confirmRoute } from "../../../src/app/api/pools/[id]/checkout/confirm/route";
import { POST as payRoute } from "../../../src/app/api/pools/[id]/checkout/pay/route";
import { POST as withdrawRoute } from "../../../src/app/api/pools/[id]/checkout/withdraw/route";
import { GET as listOrdersRoute } from "../../../src/app/api/orders/route";
import { GET as getOrderRoute } from "../../../src/app/api/orders/[id]/route";
import { PUT as pickupRoute } from "../../../src/app/api/orders/[id]/pickup/route";
import { POST as collectRoute } from "../../../src/app/api/orders/[id]/collect/route";

const ORIGIN = "http://localhost:3000";
const ID = "6f1d1b8e-3c4a-4a51-9a0e-1d2b3c4d5e6f";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const SERVER_TIME = "2026-12-21T10:00:00.000Z";
const checkout = { poolId: ID, status: "AWAITING_CONFIRMATION", quoteVersion: 2, version: 5 };
const order = { id: ID, status: "AT_HUB", pickupAttemptsRemaining: 3 };

type Result = { data: unknown; error: unknown };

function fakeClient(rpc: Result = { data: { checkout, serverTime: SERVER_TIME, outcome: "ok" }, error: null }) {
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "a0000000-0000-4000-8000-00000000000a" } }, error: null })),
    },
    rpc: vi.fn(async () => rpc),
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

const params = (id = ID) => ({ params: Promise.resolve({ id }) });
const read = async (response: Response) => ({ status: response.status, body: await response.json() });
const base = `/api/pools/${ID}/checkout`;

beforeEach(() => createClient.mockReset());

describe("without accounts or sign-in", () => {
  it("returns 503 so the browser keeps its demo simulation", async () => {
    createClient.mockResolvedValue(null);
    for (const response of [
      await getCheckoutRoute(request(base), params()),
      await payRoute(request(`${base}/pay`, { method: "POST", body: { quoteVersion: 1, requestId: REQUEST_ID } }), params()),
      await listOrdersRoute(),
      await getOrderRoute(request(`/api/orders/${ID}`), params()),
    ]) {
      expect(await read(response)).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
    }
  });

  it("returns 401 when signed out", async () => {
    createClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: null }, error: { message: "none" } }) },
    });
    expect((await read(await getCheckoutRoute(request(base), params()))).status).toBe(401);
    expect((await read(await listOrdersRoute())).status).toBe(401);
  });
});

describe("checkout writes", () => {
  it("passes only versions and choices to the database", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    await splitRoute(request(`${base}/split`, { method: "PUT", body: { equal: true, version: 5, requestId: REQUEST_ID } }), params());
    await sharedRoute(
      request(`${base}/shared`, { method: "PUT", body: { itemId: "chicken-dum-biryani", portions: 2, version: 6, requestId: REQUEST_ID } }),
      params(),
    );
    await confirmRoute(request(`${base}/confirm`, { method: "POST", body: { quoteVersion: 2, requestId: REQUEST_ID } }), params());
    await payRoute(request(`${base}/pay`, { method: "POST", body: { quoteVersion: 2, requestId: REQUEST_ID } }), params());
    await withdrawRoute(request(`${base}/withdraw`, { method: "POST", body: { version: 7, requestId: REQUEST_ID } }), params());
    expect(client.rpc.mock.calls).toEqual([
      ["checkout_vote", { p_pool_id: ID, p_equal: true, p_version: 5, p_request_id: REQUEST_ID }],
      ["checkout_share", { p_pool_id: ID, p_item_id: "chicken-dum-biryani", p_portions: 2, p_version: 6, p_request_id: REQUEST_ID }],
      ["checkout_confirm", { p_pool_id: ID, p_quote_version: 2, p_request_id: REQUEST_ID }],
      ["checkout_pay", { p_pool_id: ID, p_quote_version: 2, p_request_id: REQUEST_ID }],
      ["checkout_withdraw", { p_pool_id: ID, p_version: 7, p_request_id: REQUEST_ID }],
    ]);
  });

  it("strips the internal outcome from successful responses", async () => {
    createClient.mockResolvedValue(fakeClient());
    expect((await read(await getCheckoutRoute(request(base), params()))).body).toEqual({ checkout, serverTime: SERVER_TIME });
  });

  it("rejects client amounts and malformed bodies before the database", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    const pay = (body: unknown) => payRoute(request(`${base}/pay`, { method: "POST", body }), params());
    for (const response of [
      await pay({ quoteVersion: 2, requestId: REQUEST_ID, amountPaise: 1 }),
      await pay({ quoteVersion: 2, requestId: REQUEST_ID, totalPaise: 0 }),
      await pay({ quoteVersion: 0, requestId: REQUEST_ID }),
      await pay({ quoteVersion: 2 }),
      await sharedRoute(request(`${base}/shared`, { method: "PUT", body: { itemId: "x", portions: 21, version: 1, requestId: REQUEST_ID } }), params()),
      await sharedRoute(request(`${base}/shared`, { method: "PUT", body: { itemId: "x", portions: 1.5, version: 1, requestId: REQUEST_ID } }), params()),
      await splitRoute(request(`${base}/split`, { method: "PUT", body: { equal: "yes", version: 1, requestId: REQUEST_ID } }), params()),
    ]) {
      expect((await read(response)).status).toBe(400);
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects cross-site payments", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    const response = await payRoute(
      request(`${base}/pay`, { method: "POST", body: { quoteVersion: 2, requestId: REQUEST_ID }, origin: "https://evil.example" }),
      params(),
    );
    expect((await read(response)).status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats malformed IDs as unknown", async () => {
    createClient.mockResolvedValue(fakeClient());
    expect((await read(await getCheckoutRoute(request("/api/pools/x/checkout"), params("x")))).body.error.code).toBe("unknown_checkout");
    expect((await read(await getOrderRoute(request("/api/orders/x"), params("x")))).body.error.code).toBe("unknown_order");
  });

  it("turns a re-quote into 409 quote_changed", async () => {
    createClient.mockResolvedValue(fakeClient({ data: { checkout, serverTime: SERVER_TIME, outcome: "requoted" }, error: null }));
    const response = await confirmRoute(
      request(`${base}/confirm`, { method: "POST", body: { quoteVersion: 2, requestId: REQUEST_ID } }),
      params(),
    );
    expect(await read(response)).toMatchObject({ status: 409, body: { error: { code: "quote_changed" } } });
  });

  it.each([
    ["QA409", 409, "stale_version"],
    ["QA407", 404, "unknown_checkout"],
    ["QA435", 409, "checkout_closed"],
    ["QA436", 409, "not_confirmed"],
    ["QA433", 409, "request_conflict"],
    ["QA440", 422, "invalid_split"],
    ["XX000", 500, "internal_error"],
  ])("maps %s to %i %s", async (code, status, apiCode) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code, message: "safe copy" } }));
    const response = await read(
      await payRoute(request(`${base}/pay`, { method: "POST", body: { quoteVersion: 2, requestId: REQUEST_ID } }), params()),
    );
    expect(response).toMatchObject({ status, body: { error: { code: apiCode } } });
  });
});

describe("orders and pickup", () => {
  it("validates pickup choices", async () => {
    const client = fakeClient({ data: { order, serverTime: SERVER_TIME, outcome: "ok" }, error: null });
    createClient.mockResolvedValue(client);
    const put = (body: unknown) => pickupRoute(request(`/api/orders/${ID}/pickup`, { method: "PUT", body }), params());
    expect((await read(await put({ assistance: "ALTERNATE_HUB", alternateHubId: null, requestId: REQUEST_ID }))).status).toBe(400);
    expect((await read(await put({ assistance: "STEP_FREE", alternateHubId: "hostel-b", requestId: REQUEST_ID }))).status).toBe(400);
    expect((await read(await put({ assistance: "TELEPORT", alternateHubId: null, requestId: REQUEST_ID }))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
    expect((await read(await put({ assistance: "ALTERNATE_HUB", alternateHubId: "hostel-b", requestId: REQUEST_ID }))).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("order_pickup", {
      p_order_id: ID,
      p_assistance: "ALTERNATE_HUB",
      p_alternate_hub_id: "hostel-b",
      p_request_id: REQUEST_ID,
    });
  });

  it("reports a wrong pickup code with attempts left, and locks at zero", async () => {
    createClient.mockResolvedValue(fakeClient({ data: { order, serverTime: SERVER_TIME, outcome: "invalid_code" }, error: null }));
    const collect = () =>
      collectRoute(request(`/api/orders/${ID}/collect`, { method: "POST", body: { code: "000000", requestId: REQUEST_ID } }), params());
    expect(await read(await collect())).toEqual({
      status: 422,
      body: { error: { code: "invalid_pickup_code", message: "That code does not match. 3 attempts left." } },
    });
    createClient.mockResolvedValue(
      fakeClient({ data: { order: { ...order, pickupAttemptsRemaining: 0 }, serverTime: SERVER_TIME, outcome: "invalid_code" }, error: null }),
    );
    expect((await read(await collect())).body.error.code).toBe("pickup_locked");
  });

  it("maps pickup timing errors", async () => {
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: "QA439", message: "x" } }));
    const response = await collectRoute(
      request(`/api/orders/${ID}/collect`, { method: "POST", body: { code: "123456", requestId: REQUEST_ID } }),
      params(),
    );
    expect(await read(response)).toMatchObject({ status: 409, body: { error: { code: "pickup_not_ready" } } });
  });
});
