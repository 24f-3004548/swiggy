import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Zero-Wait and capacity delay route contracts with a fake Supabase client.
 * Capacity, pricing and permissions are enforced by the database functions.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { POST as delayRoute } from "../../../src/app/api/admin/capacity/[id]/delay/route";
import { POST as cancelRoute } from "../../../src/app/api/zero-wait/reservations/[id]/cancel/route";
import { POST as respondRoute } from "../../../src/app/api/zero-wait/reservations/[id]/respond/route";
import { GET as getRoute } from "../../../src/app/api/zero-wait/reservations/[id]/route";
import { GET as listRoute, POST as reserveRoute } from "../../../src/app/api/zero-wait/reservations/route";
import { GET as slotsRoute } from "../../../src/app/api/zero-wait/slots/route";

const ORIGIN = "http://localhost:3000";
const ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const REQUEST_ID = "1c8e3d4f-9e5b-4a7c-8d2e-3f4a5b6c7d8e";
const SERVER_TIME = "2026-12-22T06:00:00.000Z";

type Rpc = { data: unknown; error: { code: string; message: string } | null };

function request(path: string, init: { method?: string; body?: unknown; origin?: string | null } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  const origin = init.origin === undefined ? ORIGIN : init.origin;
  if (origin) headers.set("origin", origin);
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function signedIn(rpc: Rpc = { data: null, error: null }) {
  const client = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: "a0000000-0000-4000-8000-00000000000a" } }, error: null })) },
    rpc: vi.fn(async () => rpc),
  };
  createClient.mockResolvedValue(client);
  return client;
}

const signedOut = () =>
  createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) }, rpc: vi.fn() });
const unconfigured = () => createClient.mockResolvedValue(null);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const failure = (code: string, message = "Safe message.") => ({ data: null, error: { code, message } });

const read = async (response: Response) => ({
  status: response.status,
  body: response.status === 204 ? null : await response.json(),
});

const slot = {
  id: ID,
  startsAt: "2026-12-22T07:00:00.000Z",
  endsAt: "2026-12-22T07:15:00.000Z",
  capacity: 8,
  remaining: 0,
  status: "full",
  estimatedArrival: { from: "2026-12-22T07:00:00.000Z", to: "2026-12-22T07:10:00.000Z" },
  simulated: true,
};
const reservation = { id: ID, status: "reserved", slot, version: 1, simulated: true };

beforeEach(() => createClient.mockReset());

describe("GET /api/zero-wait/slots", () => {
  const path = "/api/zero-wait/slots?hubId=gate-2&restaurantId=dosa-corner&date=2026-12-23";

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect(await read(await slotsRoute(request(path)))).toMatchObject({
      status: 503,
      body: { error: { code: "accounts_unavailable" } },
    });
    signedOut();
    expect((await slotsRoute(request(path))).status).toBe(401);
  });

  it("calls list_slots with the query", async () => {
    const client = signedIn({ data: { slots: [slot], serverTime: SERVER_TIME }, error: null });
    const response = await read(await slotsRoute(request(path)));
    expect(response).toEqual({ status: 200, body: { slots: [slot], serverTime: SERVER_TIME } });
    expect(client.rpc).toHaveBeenCalledWith("list_slots", {
      p_hub_id: "gate-2",
      p_restaurant_id: "dosa-corner",
      p_date: "2026-12-23",
    });
  });

  it.each([
    ["a missing date", "/api/zero-wait/slots?hubId=gate-2&restaurantId=dosa-corner"],
    ["an impossible date", "/api/zero-wait/slots?hubId=gate-2&restaurantId=dosa-corner&date=2026-02-30"],
    ["a malformed date", "/api/zero-wait/slots?hubId=gate-2&restaurantId=dosa-corner&date=23-12-2026"],
    ["a bad hub", "/api/zero-wait/slots?hubId=Gate%202&restaurantId=dosa-corner&date=2026-12-23"],
    ["extra parameters", `${path}&userId=someone`],
  ])("rejects %s", async (_label, url) => {
    const client = signedIn();
    expect((await slotsRoute(request(url))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps database errors", async () => {
    signedIn(failure("QA454", "This restaurant is not taking reservations."));
    expect(await read(await slotsRoute(request(path)))).toMatchObject({
      status: 422,
      body: { error: { code: "restaurant_unavailable", message: "This restaurant is not taking reservations." } },
    });
  });
});

describe("POST /api/zero-wait/reservations", () => {
  const body = {
    slotId: ID,
    hubId: "gate-2",
    restaurantId: "dosa-corner",
    lines: [{ itemId: "masala-dosa", quantity: 2 }],
    requestId: REQUEST_ID,
  };
  const post = (payload: unknown, origin?: string | null) =>
    reserveRoute(request("/api/zero-wait/reservations", { method: "POST", body: payload, origin }));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await post(body)).status).toBe(503);
    signedOut();
    expect((await post(body)).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    const client = signedIn();
    expect(await read(await post(body, "https://evil.example"))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("reserves and returns the reservation with 201", async () => {
    const client = signedIn({ data: { reservation, serverTime: SERVER_TIME }, error: null });
    expect(await read(await post(body))).toEqual({ status: 201, body: reservation });
    expect(client.rpc).toHaveBeenCalledWith("reserve_window", {
      p_window_id: ID,
      p_hub_id: "gate-2",
      p_restaurant_id: "dosa-corner",
      p_lines: [{ itemId: "masala-dosa", quantity: 2 }],
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["slot_full", "That window just filled up. Choose another time."],
    ["slot_expired", "That window has closed. Choose a later time."],
  ])("returns 409 %s with alternatives", async (outcome, message) => {
    const alternative = { ...slot, id: REQUEST_ID, remaining: 3, status: "open" };
    signedIn({ data: { outcome, alternatives: [alternative], serverTime: SERVER_TIME }, error: null });
    expect(await read(await post(body))).toEqual({
      status: 409,
      body: { error: { code: outcome, message }, alternatives: [alternative] },
    });
  });

  it.each([
    ["extra fields", { ...body, userId: ID }],
    ["prices in the body", { ...body, lines: [{ itemId: "masala-dosa", quantity: 1, pricePaise: 1 }] }],
    ["a total in the body", { ...body, totalPaise: 100 }],
    ["a bad slot id", { ...body, slotId: "slot-1" }],
    ["a bad request id", { ...body, requestId: "nope" }],
    ["zero quantity", { ...body, lines: [{ itemId: "masala-dosa", quantity: 0 }] }],
    ["too high a quantity", { ...body, lines: [{ itemId: "masala-dosa", quantity: 11 }] }],
    ["fractional quantity", { ...body, lines: [{ itemId: "masala-dosa", quantity: 1.5 }] }],
    ["no lines", { ...body, lines: [] }],
    [
      "too many lines",
      { ...body, lines: Array.from({ length: 11 }, (_, index) => ({ itemId: `item-${index}`, quantity: 1 })) },
    ],
    [
      "duplicate items",
      {
        ...body,
        lines: [
          { itemId: "masala-dosa", quantity: 1 },
          { itemId: "masala-dosa", quantity: 1 },
        ],
      },
    ],
    ["a missing hub", { ...body, hubId: undefined }],
  ])("rejects %s", async (_label, payload) => {
    const client = signedIn();
    expect(await read(await post(payload))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON", async () => {
    signedIn();
    const raw = new NextRequest(`${ORIGIN}/api/zero-wait/reservations`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: "{",
    });
    expect((await reserveRoute(raw)).status).toBe(400);
  });

  it.each([
    ["QA453", 409, "already_reserved"],
    ["QA423", 422, "hub_not_served"],
    ["QA422", 422, "item_unavailable"],
    ["QA400", 400, "invalid_request"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    signedIn(failure(sqlstate));
    expect(await read(await post(body))).toMatchObject({ status, body: { error: { code, message: "Safe message." } } });
  });

  it("hides unknown database errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    signedIn(failure("23505", "duplicate key value violates unique constraint"));
    expect(await read(await post(body))).toMatchObject({ status: 500, body: { error: { code: "internal_error" } } });
    log.mockRestore();
  });
});

describe("GET /api/zero-wait/reservations", () => {
  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await listRoute()).status).toBe(503);
    signedOut();
    expect((await listRoute()).status).toBe(401);
  });

  it("lists reservations", async () => {
    const data = { reservations: [reservation], serverTime: SERVER_TIME };
    const client = signedIn({ data, error: null });
    expect(await read(await listRoute())).toEqual({ status: 200, body: data });
    expect(client.rpc).toHaveBeenCalledWith("list_reservations", {});
  });
});

describe("GET /api/zero-wait/reservations/:id", () => {
  const get = (id = ID) => getRoute(request(`/api/zero-wait/reservations/${id}`), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await get()).status).toBe(503);
    signedOut();
    expect((await get()).status).toBe(401);
  });

  it("returns the reservation", async () => {
    const client = signedIn({ data: { reservation, serverTime: SERVER_TIME }, error: null });
    expect(await read(await get())).toEqual({ status: 200, body: reservation });
    expect(client.rpc).toHaveBeenCalledWith("get_reservation", { p_reservation_id: ID });
  });

  it("treats a bad id as unknown", async () => {
    const client = signedIn();
    expect(await read(await get("not-a-uuid"))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_reservation" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps QA455 to 404", async () => {
    signedIn(failure("QA455", "That reservation does not exist."));
    expect(await read(await get())).toMatchObject({ status: 404, body: { error: { code: "unknown_reservation" } } });
  });
});

describe("POST /api/zero-wait/reservations/:id/cancel", () => {
  const body = { version: 2, requestId: REQUEST_ID };
  const post = (payload: unknown = body, id = ID, origin?: string | null) =>
    cancelRoute(request(`/api/zero-wait/reservations/${id}/cancel`, { method: "POST", body: payload, origin }), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await post()).status).toBe(503);
    signedOut();
    expect((await post()).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    signedIn();
    expect((await post(body, ID, "https://evil.example")).status).toBe(403);
  });

  it("cancels and returns the reservation", async () => {
    const cancelled = { ...reservation, status: "cancelled", version: 3 };
    const client = signedIn({ data: { reservation: cancelled, serverTime: SERVER_TIME }, error: null });
    expect(await read(await post())).toEqual({ status: 200, body: cancelled });
    expect(client.rpc).toHaveBeenCalledWith("cancel_reservation", {
      p_reservation_id: ID,
      p_version: 2,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["extra fields", { ...body, refundPaise: 100 }],
    ["a missing version", { requestId: REQUEST_ID }],
    ["a zero version", { ...body, version: 0 }],
    ["a bad request id", { ...body, requestId: "x" }],
  ])("rejects %s", async (_label, payload) => {
    const client = signedIn();
    expect((await post(payload)).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a bad id as unknown", async () => {
    signedIn();
    expect(await read(await post(body, "abc"))).toMatchObject({ status: 404, body: { error: { code: "unknown_reservation" } } });
  });

  it.each([
    ["QA456", 409, "not_cancellable"],
    ["QA455", 404, "unknown_reservation"],
    ["QA409", 409, "stale_version"],
    ["QA433", 409, "request_conflict"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    signedIn(failure(sqlstate));
    expect(await read(await post())).toMatchObject({ status, body: { error: { code } } });
  });
});

describe("POST /api/zero-wait/reservations/:id/respond", () => {
  const body = { accept: true, version: 2, requestId: REQUEST_ID };
  const post = (payload: unknown = body, id = ID, origin?: string | null) =>
    respondRoute(request(`/api/zero-wait/reservations/${id}/respond`, { method: "POST", body: payload, origin }), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await post()).status).toBe(503);
    signedOut();
    expect((await post()).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    signedIn();
    expect((await post(body, ID, "https://evil.example")).status).toBe(403);
  });

  it.each([true, false])("sends accept=%s", async (accept) => {
    const client = signedIn({ data: { reservation, serverTime: SERVER_TIME }, error: null });
    expect(await read(await post({ ...body, accept }))).toEqual({ status: 200, body: reservation });
    expect(client.rpc).toHaveBeenCalledWith("respond_reservation", {
      p_reservation_id: ID,
      p_accept: accept,
      p_version: 2,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["a string accept", { ...body, accept: "yes" }],
    ["a missing accept", { version: 2, requestId: REQUEST_ID }],
    ["extra fields", { ...body, slotId: ID }],
  ])("rejects %s", async (_label, payload) => {
    signedIn();
    expect((await post(payload)).status).toBe(400);
  });

  it("treats a bad id as unknown", async () => {
    signedIn();
    expect((await post(body, "abc")).status).toBe(404);
  });

  it("maps QA457 to 409 no_proposed_change", async () => {
    signedIn(failure("QA457"));
    expect(await read(await post())).toMatchObject({ status: 409, body: { error: { code: "no_proposed_change" } } });
  });
});

describe("POST /api/admin/capacity/:id/delay", () => {
  const body = { minutes: 15, reason: "  Kitchen rush  ", version: 4, requestId: REQUEST_ID };
  const row = { id: ID, version: 5, window: "12:30–12:45", status: "delayed", delayMinutes: 15 };
  const post = (payload: unknown = body, id = ID, origin?: string | null) =>
    delayRoute(request(`/api/admin/capacity/${id}/delay`, { method: "POST", body: payload, origin }), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await post()).status).toBe(503);
    signedOut();
    expect((await post()).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    signedIn();
    expect((await post(body, ID, "https://evil.example")).status).toBe(403);
  });

  it("delays the window with a trimmed reason", async () => {
    const client = signedIn({ data: row, error: null });
    expect(await read(await post())).toEqual({ status: 200, body: row });
    expect(client.rpc).toHaveBeenCalledWith("delay_window", {
      p_window_id: ID,
      p_minutes: 15,
      p_reason: "Kitchen rush",
      p_version: 4,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["negative minutes", { ...body, minutes: -1 }],
    ["too many minutes", { ...body, minutes: 121 }],
    ["fractional minutes", { ...body, minutes: 2.5 }],
    ["a short reason", { ...body, reason: "  ab " }],
    ["a long reason", { ...body, reason: "x".repeat(161) }],
    ["extra fields", { ...body, restaurantId: "dosa-corner" }],
    ["a missing version", { minutes: 10, reason: "Kitchen rush", requestId: REQUEST_ID }],
  ])("rejects %s", async (_label, payload) => {
    const client = signedIn();
    expect((await post(payload)).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a bad id as an unknown entity", async () => {
    signedIn();
    expect(await read(await post(body, "window-1"))).toMatchObject({ status: 404, body: { error: { code: "unknown_entity" } } });
  });

  it.each([
    ["QA403", 403, "forbidden"],
    ["QA450", 404, "unknown_entity"],
    ["QA409", 409, "stale_version"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    signedIn(failure(sqlstate));
    expect(await read(await post())).toMatchObject({ status, body: { error: { code } } });
  });
});
