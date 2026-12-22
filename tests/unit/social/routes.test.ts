import { beforeEach, describe, expect, it, vi } from "vitest";
import { params, read, request, rpcError, signedIn, signedOut } from "./helpers";

/**
 * Social safety and DineTogether route contracts with a fake Supabase client.
 * Privacy, blocking and capacity rules live in the database functions.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { DELETE as unblockRoute } from "../../../src/app/api/social/blocks/[socialId]/route";
import { GET as listBlocksRoute, POST as blockRoute } from "../../../src/app/api/social/blocks/route";
import { POST as reportRoute } from "../../../src/app/api/social/reports/route";
import { GET as getSettingsRoute, PATCH as patchSettingsRoute } from "../../../src/app/api/social/settings/route";
import { POST as joinRoute } from "../../../src/app/api/dine-together/events/[id]/join/route";
import { POST as leaveRoute } from "../../../src/app/api/dine-together/events/[id]/leave/route";
import { GET as getEventRoute } from "../../../src/app/api/dine-together/events/[id]/route";
import { GET as listEventsRoute } from "../../../src/app/api/dine-together/events/route";
import { REPORT_DETAILS_MAX } from "../../../src/lib/social/types";

const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const SOCIAL_ID = "5d2b9e7a-1c3f-4a8b-9e6d-7f0a1b2c3d4e";
const SETTINGS = { enabled: true, discoverable: false, openSeatVisible: false, showInCircles: false, version: 2 };

beforeEach(() => createClient.mockReset());

type Call = () => Promise<Response>;

const settingsPatch = { discoverable: true, version: 1, requestId: REQUEST_ID };
const reportBody = { targetType: "user", targetId: SOCIAL_ID, category: "spam", details: "Ads", requestId: REQUEST_ID };
const eventParams = () => params({ id: "late-night-chai" });

const routes: Record<string, { call: (origin?: string | null) => Call; mutation: boolean }> = {
  "GET /api/social/settings": { call: () => () => getSettingsRoute(), mutation: false },
  "PATCH /api/social/settings": {
    call: (origin) => () => patchSettingsRoute(request("/api/social/settings", { method: "PATCH", body: settingsPatch, origin })),
    mutation: true,
  },
  "GET /api/social/blocks": { call: () => () => listBlocksRoute(), mutation: false },
  "POST /api/social/blocks": {
    call: (origin) => () =>
      blockRoute(request("/api/social/blocks", { method: "POST", body: { socialId: SOCIAL_ID, requestId: REQUEST_ID }, origin })),
    mutation: true,
  },
  "DELETE /api/social/blocks/:socialId": {
    call: (origin) => () =>
      unblockRoute(request(`/api/social/blocks/${SOCIAL_ID}`, { method: "DELETE", origin }), params({ socialId: SOCIAL_ID })),
    mutation: true,
  },
  "POST /api/social/reports": {
    call: (origin) => () => reportRoute(request("/api/social/reports", { method: "POST", body: reportBody, origin })),
    mutation: true,
  },
  "GET /api/dine-together/events": {
    call: () => () => listEventsRoute(request("/api/dine-together/events?hubId=gate-2")),
    mutation: false,
  },
  "GET /api/dine-together/events/:id": {
    call: () => () => getEventRoute(request("/api/dine-together/events/late-night-chai"), eventParams()),
    mutation: false,
  },
  "POST /api/dine-together/events/:id/join": {
    call: (origin) => () =>
      joinRoute(request("/api/dine-together/events/late-night-chai/join", { method: "POST", body: { requestId: REQUEST_ID }, origin }), eventParams()),
    mutation: true,
  },
  "POST /api/dine-together/events/:id/leave": {
    call: (origin) => () =>
      leaveRoute(request("/api/dine-together/events/late-night-chai/leave", { method: "POST", body: { requestId: REQUEST_ID }, origin }), eventParams()),
    mutation: true,
  },
};

describe("account mode", () => {
  it.each(Object.keys(routes))("%s returns 503 without Supabase", async (name) => {
    createClient.mockResolvedValue(null);
    expect(await read(await routes[name].call()())).toMatchObject({ status: 503, body: { error: { code: "accounts_unavailable" } } });
  });

  it.each(Object.keys(routes))("%s returns 401 when signed out", async (name) => {
    const client = signedOut();
    createClient.mockResolvedValue(client);
    expect(await read(await routes[name].call()())).toMatchObject({ status: 401, body: { error: { code: "unauthenticated" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(routes).filter((name) => routes[name].mutation))("%s rejects cross-origin requests", async (name) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await routes[name].call("https://evil.example")())).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("/api/social/settings", () => {
  it("reads settings", async () => {
    const client = signedIn({ data: SETTINGS, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await getSettingsRoute())).toEqual({ status: 200, body: SETTINGS });
    expect(client.rpc).toHaveBeenCalledWith("get_social_settings", {});
  });

  it("sends only the provided booleans as the patch", async () => {
    const client = signedIn({ data: SETTINGS, error: null });
    createClient.mockResolvedValue(client);
    const body = { discoverable: true, showInCircles: false, version: 1, requestId: REQUEST_ID };
    const response = await read(await patchSettingsRoute(request("/api/social/settings", { method: "PATCH", body })));
    expect(response).toEqual({ status: 200, body: SETTINGS });
    expect(client.rpc).toHaveBeenCalledWith("update_social_settings", {
      p_patch: { discoverable: true, showInCircles: false },
      p_version: 1,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["no settings", { version: 1, requestId: REQUEST_ID }],
    ["a non-boolean setting", { ...settingsPatch, discoverable: "yes" }],
    ["a null setting", { ...settingsPatch, enabled: null }],
    ["extra fields", { ...settingsPatch, restricted: false }],
    ["a missing version", { discoverable: true, requestId: REQUEST_ID }],
    ["a zero version", { ...settingsPatch, version: 0 }],
    ["a bad request ID", { ...settingsPatch, requestId: "nope" }],
  ])("rejects %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(await patchSettingsRoute(request("/api/social/settings", { method: "PATCH", body })));
    expect(response).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps a stale version to 409", async () => {
    createClient.mockResolvedValue(signedIn(rpcError("QA409")));
    const response = await read(await patchSettingsRoute(request("/api/social/settings", { method: "PATCH", body: settingsPatch })));
    expect(response).toMatchObject({ status: 409, body: { error: { code: "stale_version" } } });
  });
});

describe("/api/social/blocks", () => {
  const blocks = { blocks: [{ socialId: SOCIAL_ID, displayName: "Asha K.", blockedAt: "2026-12-22T10:00:00.000Z" }] };

  it("lists blocks", async () => {
    const client = signedIn({ data: blocks, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await listBlocksRoute())).toEqual({ status: 200, body: blocks });
    expect(client.rpc).toHaveBeenCalledWith("list_blocks", {});
  });

  it("blocks a person and returns 200", async () => {
    const client = signedIn({ data: blocks, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(
      await blockRoute(request("/api/social/blocks", { method: "POST", body: { socialId: SOCIAL_ID, requestId: REQUEST_ID } })),
    );
    expect(response).toEqual({ status: 200, body: blocks });
    expect(client.rpc).toHaveBeenCalledWith("block_person", { p_social_id: SOCIAL_ID, p_request_id: REQUEST_ID });
  });

  it.each([
    ["a non-uuid social ID", { socialId: "asha", requestId: REQUEST_ID }],
    ["a missing request ID", { socialId: SOCIAL_ID }],
    ["extra fields", { socialId: SOCIAL_ID, requestId: REQUEST_ID, userId: SOCIAL_ID }],
  ])("rejects %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await read(await blockRoute(request("/api/social/blocks", { method: "POST", body })))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["QA475", 422, "cannot_block_self"],
    ["QA474", 404, "unknown_person"],
    ["QA470", 403, "social_disabled"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    createClient.mockResolvedValue(signedIn(rpcError(sqlstate)));
    const response = await read(
      await blockRoute(request("/api/social/blocks", { method: "POST", body: { socialId: SOCIAL_ID, requestId: REQUEST_ID } })),
    );
    expect(response).toMatchObject({ status, body: { error: { code } } });
  });

  it("unblocks a person", async () => {
    const client = signedIn({ data: { blocks: [] }, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(
      await unblockRoute(request(`/api/social/blocks/${SOCIAL_ID}`, { method: "DELETE" }), params({ socialId: SOCIAL_ID })),
    );
    expect(response).toEqual({ status: 200, body: { blocks: [] } });
    expect(client.rpc).toHaveBeenCalledWith("unblock_person", { p_social_id: SOCIAL_ID });
  });

  it("treats a malformed social ID as an unknown person", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(
      await unblockRoute(request("/api/social/blocks/asha", { method: "DELETE" }), params({ socialId: "asha" })),
    );
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_person" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/social/reports", () => {
  const receipt = { id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", status: "open", createdAt: "2026-12-22T10:00:00.000Z" };
  const post = (body: unknown) => reportRoute(request("/api/social/reports", { method: "POST", body }));

  it("files a report and returns 201 with trimmed details", async () => {
    const client = signedIn({ data: receipt, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(await post({ ...reportBody, details: "  Spam links  " }));
    expect(response).toEqual({ status: 201, body: receipt });
    expect(client.rpc).toHaveBeenCalledWith("create_report", {
      p_target_type: "user",
      p_target_id: SOCIAL_ID,
      p_category: "spam",
      p_details: "Spam links",
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["event", "late-night-chai"],
    ["circle", "night-owls"],
  ])("accepts %s targets with public IDs and empty details", async (targetType, targetId) => {
    const client = signedIn({ data: receipt, error: null });
    createClient.mockResolvedValue(client);
    expect((await read(await post({ ...reportBody, targetType, targetId, details: "" }))).status).toBe(201);
    expect(client.rpc).toHaveBeenCalledWith("create_report", expect.objectContaining({ p_target_type: targetType, p_target_id: targetId, p_details: "" }));
  });

  it.each([
    ["details that are too long", { ...reportBody, details: "x".repeat(REPORT_DETAILS_MAX + 1) }],
    ["a user target that is not a uuid", { ...reportBody, targetId: "asha" }],
    ["an event target with a bad ID", { ...reportBody, targetType: "event", targetId: "x".repeat(65) }],
    ["an unknown target type", { ...reportBody, targetType: "order" }],
    ["an unknown category", { ...reportBody, category: "rude" }],
    ["missing details", { targetType: "user", targetId: SOCIAL_ID, category: "spam", requestId: REQUEST_ID }],
    ["extra fields", { ...reportBody, reporterId: SOCIAL_ID }],
  ])("rejects %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await post(body))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("allows details at the limit after trimming", async () => {
    createClient.mockResolvedValue(signedIn({ data: receipt, error: null }));
    expect((await read(await post({ ...reportBody, details: ` ${"x".repeat(REPORT_DETAILS_MAX)} ` }))).status).toBe(201);
  });

  it("maps an unknown target to 404", async () => {
    createClient.mockResolvedValue(signedIn(rpcError("QA476")));
    expect(await read(await post(reportBody))).toMatchObject({ status: 404, body: { error: { code: "unknown_report_target" } } });
  });
});

describe("DineTogether", () => {
  const event = { id: "late-night-chai", hubId: "gate-2", seatsLeft: 3, joined: true };

  it("lists events at a hub", async () => {
    const client = signedIn({ data: { events: [event], serverTime: "2026-12-22T10:00:00.000Z" }, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(await listEventsRoute(request("/api/dine-together/events?hubId=gate-2")));
    expect(response.status).toBe(200);
    expect(response.body.events).toEqual([event]);
    expect(client.rpc).toHaveBeenCalledWith("list_dining_events", { p_hub_id: "gate-2" });
  });

  it.each([["missing", ""], ["malformed", "?hubId=Gate%202"]])("rejects a %s hub ID", async (_label, query) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await read(await listEventsRoute(request(`/api/dine-together/events${query}`)))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps social_disabled to 403", async () => {
    createClient.mockResolvedValue(signedIn(rpcError("QA470")));
    const response = await read(await listEventsRoute(request("/api/dine-together/events?hubId=gate-2")));
    expect(response).toMatchObject({ status: 403, body: { error: { code: "social_disabled" } } });
  });

  it("reads one event and ignores hubId", async () => {
    const client = signedIn({ data: { event }, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(await getEventRoute(request("/api/dine-together/events/late-night-chai?hubId=gate-2"), eventParams()));
    expect(response).toEqual({ status: 200, body: { event } });
    expect(client.rpc).toHaveBeenCalledWith("get_dining_event", { p_event_id: "late-night-chai" });
  });

  it("treats a malformed event ID as unknown", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(await getEventRoute(request("/api/dine-together/events/x"), params({ id: "Bad ID!" })));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_event" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["join", joinRoute, "join_dining_event"],
    ["leave", leaveRoute, "leave_dining_event"],
  ] as const)("%s calls %s", async (action, route, rpcName) => {
    const client = signedIn({ data: { event }, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(
      await route(request(`/api/dine-together/events/late-night-chai/${action}`, { method: "POST", body: { requestId: REQUEST_ID } }), eventParams()),
    );
    expect(response).toEqual({ status: 200, body: { event } });
    expect(client.rpc).toHaveBeenCalledWith(rpcName, { p_event_id: "late-night-chai", p_request_id: REQUEST_ID });
  });

  it.each([
    ["a missing request ID", {}],
    ["a bad request ID", { requestId: "nope" }],
    ["extra fields", { requestId: REQUEST_ID, seats: 2 }],
  ])("join rejects %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(await joinRoute(request("/api/dine-together/events/late-night-chai/join", { method: "POST", body }), eventParams()));
    expect(response.status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("join treats a malformed event ID as unknown", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(
      await joinRoute(request("/api/dine-together/events/x/join", { method: "POST", body: { requestId: REQUEST_ID } }), params({ id: "Bad ID!" })),
    );
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_event" } } });
  });

  it.each([
    ["QA472", 409, "event_full"],
    ["QA473", 409, "event_closed"],
    ["QA471", 404, "unknown_event"],
    ["QA470", 403, "social_disabled"],
    ["QA403", 403, "forbidden"],
  ])("join maps %s to %i %s", async (sqlstate, status, code) => {
    createClient.mockResolvedValue(signedIn(rpcError(sqlstate, "This meal is full.")));
    const response = await read(
      await joinRoute(request("/api/dine-together/events/late-night-chai/join", { method: "POST", body: { requestId: REQUEST_ID } }), eventParams()),
    );
    expect(response).toMatchObject({ status, body: { error: { code } } });
  });

  it("hides unexpected database errors", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    createClient.mockResolvedValue(signedIn(rpcError("42P01", "relation does not exist")));
    const response = await read(await getEventRoute(request("/api/dine-together/events/late-night-chai"), eventParams()));
    expect(response).toMatchObject({ status: 500, body: { error: { code: "internal_error" } } });
    expect(JSON.stringify(response.body)).not.toContain("relation");
    error.mockRestore();
  });
});
