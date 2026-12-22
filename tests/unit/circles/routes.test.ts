import { beforeEach, describe, expect, it, vi } from "vitest";
import { params, read, request, rpcError, signedIn, signedOut } from "../social/helpers";

/**
 * Food Circles route contracts with a fake Supabase client. Membership
 * privacy and count rounding are enforced by the database functions.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { POST as hideRoute } from "../../../src/app/api/circles/[id]/hide/route";
import { POST as joinRoute } from "../../../src/app/api/circles/[id]/join/route";
import { POST as leaveRoute } from "../../../src/app/api/circles/[id]/leave/route";
import { GET as getRoute } from "../../../src/app/api/circles/[id]/route";
import { GET as listRoute } from "../../../src/app/api/circles/route";

const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const CIRCLE = { id: "night-owls", name: "Night owls", description: "Late snacks", memberCount: 5, joined: false, hidden: false };
const DETAIL = { circle: CIRCLE, related: { pools: [], routines: [], events: [] } };
const circleParams = () => params({ id: "night-owls" });

beforeEach(() => createClient.mockReset());

const post = (
  route: typeof joinRoute,
  action: string,
  body: unknown,
  init: { query?: string; origin?: string | null; id?: string } = {},
) =>
  route(
    request(`/api/circles/night-owls/${action}${init.query ?? "?hubId=gate-2"}`, { method: "POST", body, origin: init.origin }),
    params({ id: init.id ?? "night-owls" }),
  );

const routes: Record<string, { call: (origin?: string | null) => Promise<Response>; mutation: boolean }> = {
  "GET /api/circles": { call: () => listRoute(request("/api/circles?hubId=gate-2")), mutation: false },
  "GET /api/circles/:id": { call: () => getRoute(request("/api/circles/night-owls?hubId=gate-2"), circleParams()), mutation: false },
  "POST /api/circles/:id/join": { call: (origin) => post(joinRoute, "join", { requestId: REQUEST_ID }, { origin }), mutation: true },
  "POST /api/circles/:id/leave": { call: (origin) => post(leaveRoute, "leave", { requestId: REQUEST_ID }, { origin }), mutation: true },
  "POST /api/circles/:id/hide": {
    call: (origin) => post(hideRoute, "hide", { hidden: true, requestId: REQUEST_ID }, { origin }),
    mutation: true,
  },
};

describe("account mode", () => {
  it.each(Object.keys(routes))("%s returns 503 without Supabase", async (name) => {
    createClient.mockResolvedValue(null);
    expect(await read(await routes[name].call())).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
  });

  it.each(Object.keys(routes))("%s returns 401 when signed out", async (name) => {
    const client = signedOut();
    createClient.mockResolvedValue(client);
    expect(await read(await routes[name].call())).toMatchObject({ status: 401, body: { error: { code: "unauthenticated" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(routes).filter((name) => routes[name].mutation))("%s rejects cross-origin requests", async (name) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await routes[name].call("https://evil.example"))).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(routes))("%s maps social_disabled to 403", async (name) => {
    createClient.mockResolvedValue(signedIn(rpcError("QA470")));
    expect(await read(await routes[name].call())).toMatchObject({ status: 403, body: { error: { code: "social_disabled" } } });
  });
});

describe("GET /api/circles", () => {
  it("lists circles at a hub", async () => {
    const client = signedIn({ data: { circles: [CIRCLE] }, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await listRoute(request("/api/circles?hubId=gate-2")))).toEqual({ status: 200, body: { circles: [CIRCLE] } });
    expect(client.rpc).toHaveBeenCalledWith("list_circles", { p_hub_id: "gate-2" });
  });

  it.each([["missing", ""], ["malformed", "?hubId=Gate%202"]])("rejects a %s hub ID", async (_label, query) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await listRoute(request(`/api/circles${query}`)))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("GET /api/circles/:id", () => {
  it("reads a circle in the hub's context", async () => {
    const client = signedIn({ data: DETAIL, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await getRoute(request("/api/circles/night-owls?hubId=gate-2"), circleParams()))).toEqual({ status: 200, body: DETAIL });
    expect(client.rpc).toHaveBeenCalledWith("get_circle", { p_circle_id: "night-owls", p_hub_id: "gate-2" });
  });

  it("requires a hub ID", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await read(await getRoute(request("/api/circles/night-owls"), circleParams()))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a malformed circle ID as unknown", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(await getRoute(request("/api/circles/x?hubId=gate-2"), params({ id: "Night Owls!" })));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_circle" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps QA478 to unknown_circle", async () => {
    createClient.mockResolvedValue(signedIn(rpcError("QA478")));
    const response = await read(await getRoute(request("/api/circles/night-owls?hubId=gate-2"), circleParams()));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_circle" } } });
  });
});

describe("circle actions", () => {
  it.each([
    ["join", joinRoute, { requestId: REQUEST_ID }, "join"],
    ["leave", leaveRoute, { requestId: REQUEST_ID }, "leave"],
    ["hide", hideRoute, { hidden: true, requestId: REQUEST_ID }, "hide"],
    ["hide", hideRoute, { hidden: false, requestId: REQUEST_ID }, "show"],
  ] as const)("%s with %o sends p_action %s", async (path, route, body, action) => {
    const client = signedIn({ data: DETAIL, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await post(route, path, body))).toEqual({ status: 200, body: DETAIL });
    expect(client.rpc).toHaveBeenCalledWith("circle_action", {
      p_circle_id: "night-owls",
      p_hub_id: "gate-2",
      p_action: action,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["join without a request ID", joinRoute, "join", {}],
    ["join with extra fields", joinRoute, "join", { requestId: REQUEST_ID, action: "hide" }],
    ["leave with a bad request ID", leaveRoute, "leave", { requestId: "nope" }],
    ["hide without hidden", hideRoute, "hide", { requestId: REQUEST_ID }],
    ["hide with a non-boolean hidden", hideRoute, "hide", { hidden: "true", requestId: REQUEST_ID }],
    ["hide with extra fields", hideRoute, "hide", { hidden: true, requestId: REQUEST_ID, userId: REQUEST_ID }],
  ] as const)("rejects %s", async (_label, route, path, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await post(route, path, body))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("requires a hub ID", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await read(await post(joinRoute, "join", { requestId: REQUEST_ID }, { query: "" }))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a malformed circle ID as unknown", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(await post(leaveRoute, "leave", { requestId: REQUEST_ID }, { id: "x".repeat(65) }));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_circle" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps a restricted account to 403 forbidden", async () => {
    createClient.mockResolvedValue(signedIn(rpcError("QA403")));
    expect(await read(await post(joinRoute, "join", { requestId: REQUEST_ID }))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
  });
});
