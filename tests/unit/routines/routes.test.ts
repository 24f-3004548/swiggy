import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Routine and notification route contracts with a fake Supabase client.
 * Scheduling rules, limits and reminders are enforced by the database.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { POST as readRoute } from "../../../src/app/api/notifications/[id]/read/route";
import { GET as notificationsRoute } from "../../../src/app/api/notifications/route";
import { DELETE as deleteRoute, PATCH as patchRoute } from "../../../src/app/api/routines/[id]/route";
import { POST as skipRoute } from "../../../src/app/api/routines/[id]/skip/route";
import { GET as listRoute, POST as createRoute } from "../../../src/app/api/routines/route";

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

const routine = {
  id: ID,
  name: "Lunch",
  preset: "lunch_break",
  weekdays: [1, 3, 5],
  time: "12:30",
  timezone: "Asia/Kolkata",
  restaurantId: "dosa-corner",
  hubId: "gate-2",
  status: "active",
  reminders: { enabled: false, minutesBefore: 15 },
  upcoming: [],
  version: 1,
};

beforeEach(() => createClient.mockReset());

describe("GET /api/routines", () => {
  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect(await read(await listRoute())).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
    signedOut();
    expect((await listRoute()).status).toBe(401);
  });

  it("lists routines", async () => {
    const data = { routines: [routine], serverTime: SERVER_TIME };
    const client = signedIn({ data, error: null });
    expect(await read(await listRoute())).toEqual({ status: 200, body: data });
    expect(client.rpc).toHaveBeenCalledWith("list_routines", {});
  });
});

describe("POST /api/routines", () => {
  const body = {
    name: "  Lunch  ",
    preset: "lunch_break",
    weekdays: [1, 3, 5],
    time: "12:30",
    restaurantId: "dosa-corner",
    hubId: "gate-2",
    requestId: REQUEST_ID,
  };
  const post = (payload: unknown = body, origin?: string | null) =>
    createRoute(request("/api/routines", { method: "POST", body: payload, origin }));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await post()).status).toBe(503);
    signedOut();
    expect((await post()).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    const client = signedIn();
    expect(await read(await post(body, "https://evil.example"))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("creates a routine with reminders off by default", async () => {
    const client = signedIn({ data: routine, error: null });
    expect(await read(await post())).toEqual({ status: 201, body: routine });
    expect(client.rpc).toHaveBeenCalledWith("create_routine", {
      p_name: "Lunch",
      p_preset: "lunch_break",
      p_weekdays: [1, 3, 5],
      p_time: "12:30",
      p_restaurant_id: "dosa-corner",
      p_hub_id: "gate-2",
      p_reminders: null,
      p_request_id: REQUEST_ID,
    });
  });

  it("passes opted-in reminders", async () => {
    const client = signedIn({ data: routine, error: null });
    const reminders = { enabled: true, minutesBefore: 30 };
    expect((await post({ ...body, reminders })).status).toBe(201);
    expect(client.rpc).toHaveBeenCalledWith("create_routine", expect.objectContaining({ p_reminders: reminders }));
  });

  it.each([
    ["extra fields", { ...body, userId: ID }],
    ["prices in the body", { ...body, pricePaise: 12000 }],
    ["an empty name", { ...body, name: "   " }],
    ["a long name", { ...body, name: "x".repeat(41) }],
    ["an unknown preset", { ...body, preset: "brunch" }],
    ["duplicate weekdays", { ...body, weekdays: [1, 1] }],
    ["no weekdays", { ...body, weekdays: [] }],
    ["a weekday out of range", { ...body, weekdays: [7] }],
    ["a fractional weekday", { ...body, weekdays: [1.5] }],
    ["an hour of 24", { ...body, time: "24:00" }],
    ["a single-digit hour", { ...body, time: "9:30" }],
    ["seconds", { ...body, time: "12:30:00" }],
    ["minutes out of range", { ...body, time: "12:60" }],
    ["an unsupported reminder", { ...body, reminders: { enabled: true, minutesBefore: 45 } }],
    ["extra reminder fields", { ...body, reminders: { enabled: true, minutesBefore: 15, channel: "sms" } }],
    ["a bad request id", { ...body, requestId: "nope" }],
    ["a bad restaurant id", { ...body, restaurantId: "Dosa Corner" }],
  ])("rejects %s", async (_label, payload) => {
    const client = signedIn();
    expect(await read(await post(payload))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["QA461", 422, "routine_limit"],
    ["QA462", 422, "invalid_schedule"],
    ["QA423", 422, "hub_not_served"],
    ["QA403", 403, "forbidden"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    signedIn(failure(sqlstate, "You can keep up to ten routines."));
    expect(await read(await post())).toMatchObject({
      status,
      body: { error: { code, message: "You can keep up to ten routines." } },
    });
  });
});

describe("PATCH /api/routines/:id", () => {
  const patch = (payload: unknown, id = ID, origin?: string | null) =>
    patchRoute(request(`/api/routines/${id}`, { method: "PATCH", body: payload, origin }), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await patch({ status: "paused", version: 1, requestId: REQUEST_ID })).status).toBe(503);
    signedOut();
    expect((await patch({ status: "paused", version: 1, requestId: REQUEST_ID })).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    signedIn();
    expect((await patch({ status: "paused", version: 1, requestId: REQUEST_ID }, ID, "https://evil.example")).status).toBe(403);
  });

  it("sends only the provided fields", async () => {
    const client = signedIn({ data: { ...routine, status: "paused", version: 2 }, error: null });
    const response = await read(await patch({ status: "paused", version: 1, requestId: REQUEST_ID }));
    expect(response).toMatchObject({ status: 200, body: { status: "paused", version: 2 } });
    expect(client.rpc).toHaveBeenCalledWith("update_routine", {
      p_routine_id: ID,
      p_patch: { status: "paused" },
      p_version: 1,
      p_request_id: REQUEST_ID,
    });
  });

  it("sends every editable field with contract names", async () => {
    const client = signedIn({ data: routine, error: null });
    const fields = {
      name: " Late lunch ",
      weekdays: [2, 4],
      time: "13:15",
      restaurantId: "biryani-house",
      hubId: "library",
      status: "active",
      reminders: { enabled: true, minutesBefore: 10 },
    };
    expect((await patch({ ...fields, version: 3, requestId: REQUEST_ID })).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("update_routine", {
      p_routine_id: ID,
      p_patch: { ...fields, name: "Late lunch" },
      p_version: 3,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["no fields", { version: 1, requestId: REQUEST_ID }],
    ["a preset change", { preset: "post_gym", version: 1, requestId: REQUEST_ID }],
    ["a cancelled status", { status: "cancelled", version: 1, requestId: REQUEST_ID }],
    ["duplicate weekdays", { weekdays: [0, 0], version: 1, requestId: REQUEST_ID }],
    ["a bad time", { time: "7pm", version: 1, requestId: REQUEST_ID }],
    ["a missing version", { name: "Lunch", requestId: REQUEST_ID }],
    ["extra fields", { name: "Lunch", userId: ID, version: 1, requestId: REQUEST_ID }],
  ])("rejects %s", async (_label, payload) => {
    const client = signedIn();
    expect((await patch(payload)).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a bad id as unknown", async () => {
    signedIn();
    expect(await read(await patch({ status: "paused", version: 1, requestId: REQUEST_ID }, "routine-1"))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_routine" } },
    });
  });

  it.each([
    ["QA409", 409, "stale_version"],
    ["QA460", 404, "unknown_routine"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    signedIn(failure(sqlstate));
    expect(await read(await patch({ status: "paused", version: 1, requestId: REQUEST_ID }))).toMatchObject({
      status,
      body: { error: { code } },
    });
  });
});

describe("DELETE /api/routines/:id", () => {
  const remove = (id = ID, origin?: string | null) =>
    deleteRoute(request(`/api/routines/${id}`, { method: "DELETE", origin }), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await remove()).status).toBe(503);
    signedOut();
    expect((await remove()).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    const client = signedIn();
    expect((await remove(ID, "https://evil.example")).status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("cancels with 204", async () => {
    const client = signedIn();
    const response = await remove();
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(client.rpc).toHaveBeenCalledWith("cancel_routine", { p_routine_id: ID });
  });

  it("treats a bad id or a missing routine as unknown", async () => {
    signedIn();
    expect((await remove("nope")).status).toBe(404);
    signedIn(failure("QA460"));
    expect(await read(await remove())).toMatchObject({ status: 404, body: { error: { code: "unknown_routine" } } });
  });
});

describe("POST /api/routines/:id/skip", () => {
  const body = { date: "2026-12-23", version: 2, requestId: REQUEST_ID };
  const post = (payload: unknown = body, id = ID, origin?: string | null) =>
    skipRoute(request(`/api/routines/${id}/skip`, { method: "POST", body: payload, origin }), params(id));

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

  it("skips by default", async () => {
    const client = signedIn({ data: routine, error: null });
    expect(await read(await post())).toEqual({ status: 200, body: routine });
    expect(client.rpc).toHaveBeenCalledWith("skip_routine", {
      p_routine_id: ID,
      p_date: "2026-12-23",
      p_skip: true,
      p_version: 2,
      p_request_id: REQUEST_ID,
    });
  });

  it("restores with skip false", async () => {
    const client = signedIn({ data: routine, error: null });
    expect((await post({ ...body, skip: false })).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("skip_routine", expect.objectContaining({ p_skip: false }));
  });

  it.each([
    ["an impossible date", { ...body, date: "2026-13-01" }],
    ["a malformed date", { ...body, date: "23/12/2026" }],
    ["a timestamp", { ...body, date: "2026-12-23T00:00:00Z" }],
    ["a string skip", { ...body, skip: "true" }],
    ["extra fields", { ...body, all: true }],
  ])("rejects %s", async (_label, payload) => {
    const client = signedIn();
    expect((await post(payload)).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a bad id as unknown", async () => {
    signedIn();
    expect((await post(body, "x")).status).toBe(404);
  });

  it.each([
    ["QA462", 422, "invalid_schedule"],
    ["QA409", 409, "stale_version"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    signedIn(failure(sqlstate));
    expect(await read(await post())).toMatchObject({ status, body: { error: { code } } });
  });
});

describe("GET /api/notifications", () => {
  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await notificationsRoute()).status).toBe(503);
    signedOut();
    expect((await notificationsRoute()).status).toBe(401);
  });

  it("lists notifications", async () => {
    const data = { notifications: [], unread: 0, serverTime: SERVER_TIME };
    const client = signedIn({ data, error: null });
    expect(await read(await notificationsRoute())).toEqual({ status: 200, body: data });
    expect(client.rpc).toHaveBeenCalledWith("list_notifications", {});
  });
});

describe("POST /api/notifications/:id/read", () => {
  const post = (id = ID, origin?: string | null) =>
    readRoute(request(`/api/notifications/${id}/read`, { method: "POST", origin }), params(id));

  it("needs accounts and sign-in", async () => {
    unconfigured();
    expect((await post()).status).toBe(503);
    signedOut();
    expect((await post()).status).toBe(401);
  });

  it("rejects cross-origin requests", async () => {
    signedIn();
    expect((await post(ID, "https://evil.example")).status).toBe(403);
  });

  it("marks read with 204", async () => {
    const client = signedIn();
    expect((await post()).status).toBe(204);
    expect(client.rpc).toHaveBeenCalledWith("read_notification", { p_notification_id: ID });
  });

  it("treats a bad id or a missing notification as unknown", async () => {
    const client = signedIn();
    expect(await read(await post("n-1"))).toMatchObject({ status: 404, body: { error: { code: "unknown_notification" } } });
    expect(client.rpc).not.toHaveBeenCalled();
    signedIn(failure("QA490"));
    expect((await post()).status).toBe(404);
  });
});
