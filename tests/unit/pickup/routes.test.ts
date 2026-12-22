import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Hub staff pickup route contracts with a fake Supabase client. Hub scope,
 * attempt counting and code hashing are proven by the database tests.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as hubsRoute } from "../../../src/app/api/staff/hubs/route";
import { GET as bagsRoute } from "../../../src/app/api/staff/hubs/[hubId]/bags/route";
import { POST as verifyRoute } from "../../../src/app/api/staff/bags/[id]/verify/route";
import { POST as recoverRoute } from "../../../src/app/api/staff/bags/[id]/recover/route";
import { POST as collectRoute } from "../../../src/app/api/staff/bags/[id]/collect/route";

const ORIGIN = "http://localhost:3000";
const BAG = "6f1d1b8e-3c4a-4a51-9a0e-1d2b3c4d5e6f";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const SERVER_TIME = "2026-12-22T10:00:00.000Z";
const CODE = "482915";
const bag = {
  id: BAG,
  orderRef: "Q-104",
  restaurant: "Biryani House",
  status: "ready",
  attemptsLeft: 3,
  verified: false,
  itemCount: 2,
  kind: "pool",
  version: 4,
};

type Result = { data: unknown; error: unknown };

function fakeClient(rpc: Result = { data: { ok: true, bag }, error: null }) {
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

const params = (id = BAG) => ({ params: Promise.resolve({ id }) });
const hubParams = (hubId = "north-hub") => ({ params: Promise.resolve({ hubId }) });
const read = async (response: Response) => ({ status: response.status, body: await response.json() });
const verify = (body: unknown, id = BAG, origin?: string | null) =>
  verifyRoute(request(`/api/staff/bags/${id}/verify`, { method: "POST", body, origin }), params(id));
const recover = (body: unknown, id = BAG) =>
  recoverRoute(request(`/api/staff/bags/${id}/recover`, { method: "POST", body }), params(id));
const collect = (body: unknown, id = BAG) =>
  collectRoute(request(`/api/staff/bags/${id}/collect`, { method: "POST", body }), params(id));

beforeEach(() => createClient.mockReset());
afterEach(() => vi.restoreAllMocks());

describe("without accounts or sign-in", () => {
  it("returns 503 without Supabase", async () => {
    createClient.mockResolvedValue(null);
    for (const response of [
      await hubsRoute(),
      await bagsRoute(request("/api/staff/hubs/north-hub/bags"), hubParams()),
      await verify({ code: CODE, requestId: REQUEST_ID }),
      await collect({ requestId: REQUEST_ID }),
    ]) {
      expect(await read(response)).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
    }
  });

  it("returns 401 when signed out", async () => {
    createClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: null }, error: { message: "none" } }) },
    });
    expect((await read(await hubsRoute())).status).toBe(401);
    expect((await read(await verify({ code: CODE, requestId: REQUEST_ID }))).status).toBe(401);
  });
});

describe("staff reads", () => {
  it("lists hubs and a hub's bags with exact RPC parameters", async () => {
    const client = fakeClient({ data: { items: [bag], serverTime: SERVER_TIME }, error: null });
    createClient.mockResolvedValue(client);
    await hubsRoute();
    const bags = await read(await bagsRoute(request("/api/staff/hubs/north-hub/bags"), hubParams()));
    expect(bags).toEqual({ status: 200, body: { items: [bag], serverTime: SERVER_TIME } });
    expect(client.rpc.mock.calls).toEqual([
      ["staff_hubs", {}],
      ["staff_bags", { p_hub_id: "north-hub" }],
    ]);
  });

  it("treats a malformed hub id as an unknown hub", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    const response = await read(await bagsRoute(request("/api/staff/hubs/North_Hub/bags"), hubParams("North_Hub")));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_hub" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("verification", () => {
  it("passes the code to the database and never returns it", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    const response = await verify({ code: CODE, requestId: REQUEST_ID });
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ ok: true, bag });
    expect(text).not.toContain(CODE);
    expect(client.rpc.mock.calls).toEqual([
      ["staff_verify", { p_bag_id: BAG, p_code: CODE, p_request_id: REQUEST_ID }],
    ]);
  });

  it("returns 200 for wrong, locked and expired outcomes", async () => {
    for (const data of [
      { ok: false, code: "wrong_code", attemptsLeft: 2, bag: { ...bag, attemptsLeft: 2 } },
      { ok: false, code: "locked", bag: { ...bag, status: "locked", attemptsLeft: 0 } },
      { ok: false, code: "expired", bag },
    ]) {
      createClient.mockResolvedValue(fakeClient({ data, error: null }));
      const response = await verify({ code: "000000", requestId: REQUEST_ID });
      expect(await read(response)).toEqual({ status: 200, body: data });
    }
  });

  it("sends wrong-format codes to the database so they count as attempts", async () => {
    const client = fakeClient({ data: { ok: false, code: "wrong_code", attemptsLeft: 2, bag }, error: null });
    createClient.mockResolvedValue(client);
    expect((await verify({ code: "12ab", requestId: REQUEST_ID })).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("staff_verify", { p_bag_id: BAG, p_code: "12ab", p_request_id: REQUEST_ID });
  });

  it("never logs codes or request bodies, even on unexpected errors", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: "XX000", message: `bad ${CODE}` } }));
    const response = await verify({ code: CODE, requestId: REQUEST_ID });
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain(CODE);
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(CODE);
    }
  });

  it("rejects malformed bodies before the database", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    for (const body of [
      { code: "1234567890123", requestId: REQUEST_ID },
      { code: 482915, requestId: REQUEST_ID },
      { code: CODE },
      { code: CODE, requestId: "nope" },
      { code: CODE, requestId: REQUEST_ID, bagId: BAG },
    ]) {
      const response = await read(await verify(body));
      expect(response).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
      expect(JSON.stringify(response.body)).not.toContain(CODE);
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects cross-site requests", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    const response = await read(await verify({ code: CODE, requestId: REQUEST_ID }, BAG, "https://evil.example"));
    expect(response).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a malformed bag id as an unknown bag", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    for (const response of [
      await verify({ code: CODE, requestId: REQUEST_ID }, "bag-1"),
      await recover({ reason: "Checked ID card", requestId: REQUEST_ID }, "bag-1"),
      await collect({ requestId: REQUEST_ID }, "bag-1"),
    ]) {
      expect(await read(response)).toMatchObject({ status: 404, body: { error: { code: "unknown_bag" } } });
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("recover and collect", () => {
  it("passes the trimmed reason and request ids", async () => {
    const client = fakeClient({ data: bag, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await recover({ reason: "  Checked student ID  ", requestId: REQUEST_ID }))).toEqual({
      status: 200,
      body: bag,
    });
    await collect({ requestId: REQUEST_ID });
    expect(client.rpc.mock.calls).toEqual([
      ["staff_recover", { p_bag_id: BAG, p_reason: "Checked student ID", p_request_id: REQUEST_ID }],
      ["staff_collect", { p_bag_id: BAG, p_request_id: REQUEST_ID }],
    ]);
  });

  it("validates recovery reasons and collect bodies", async () => {
    const client = fakeClient();
    createClient.mockResolvedValue(client);
    for (const response of [
      await recover({ reason: "  ok ", requestId: REQUEST_ID }),
      await recover({ reason: "x".repeat(201), requestId: REQUEST_ID }),
      await recover({ reason: "Checked student ID" }),
      await collect({}),
      await collect({ requestId: REQUEST_ID, code: CODE }),
    ]) {
      expect((await read(response)).status).toBe(400);
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("database errors", () => {
  it.each([
    ["QA403", 403, "forbidden"],
    ["QA480", 404, "unknown_bag"],
    ["QA481", 409, "not_verified"],
    ["QA482", 409, "already_collected"],
    ["QA439", 409, "pickup_not_ready"],
    ["QA409", 409, "stale_version"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: sqlstate, message: "Safe copy." } }));
    expect(await read(await collect({ requestId: REQUEST_ID }))).toEqual({
      status,
      body: { error: { code, message: "Safe copy." } },
    });
  });

  it("returns 403 for non-staff reads", async () => {
    createClient.mockResolvedValue(fakeClient({ data: null, error: { code: "QA403", message: "Hub staff only." } }));
    expect(await read(await hubsRoute())).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
  });
});
