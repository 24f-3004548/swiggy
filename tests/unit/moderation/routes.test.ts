import { beforeEach, describe, expect, it, vi } from "vitest";
import { params, read, request, rpcError, signedIn, signedOut } from "../social/helpers";

/**
 * Moderation route contracts with a fake Supabase client. Campus scoping and
 * audit entries are enforced by the database functions.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { POST as actionRoute } from "../../../src/app/api/moderation/actions/route";
import { GET as getRoute, PATCH as patchRoute } from "../../../src/app/api/moderation/reports/[id]/route";
import { GET as listRoute } from "../../../src/app/api/moderation/reports/route";

const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const REPORT_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const REPORT = { id: REPORT_ID, status: "reviewing", resolutionNote: null, version: 3, audit: [] };
const LIST = { reports: [], page: 1, pageSize: 20, total: 0 };
const reportParams = () => params({ id: REPORT_ID });
const update = { status: "resolved", resolutionNote: "Spoke to the host", version: 2, requestId: REQUEST_ID };
const action = { reportId: REPORT_ID, action: "hide_event", note: "Fake event", requestId: REQUEST_ID };

beforeEach(() => createClient.mockReset());

const patch = (body: unknown, origin?: string | null, id = REPORT_ID) =>
  patchRoute(request(`/api/moderation/reports/${id}`, { method: "PATCH", body, origin }), params({ id }));
const act = (body: unknown, origin?: string | null) =>
  actionRoute(request("/api/moderation/actions", { method: "POST", body, origin }));

const routes: Record<string, { call: (origin?: string | null) => Promise<Response>; mutation: boolean }> = {
  "GET /api/moderation/reports": { call: () => listRoute(request("/api/moderation/reports")), mutation: false },
  "GET /api/moderation/reports/:id": {
    call: () => getRoute(request(`/api/moderation/reports/${REPORT_ID}`), reportParams()),
    mutation: false,
  },
  "PATCH /api/moderation/reports/:id": { call: (origin) => patch(update, origin), mutation: true },
  "POST /api/moderation/actions": { call: (origin) => act(action, origin), mutation: true },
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

  it.each(Object.keys(routes))("%s maps QA403 to 403 forbidden for non-moderators", async (name) => {
    createClient.mockResolvedValue(signedIn(rpcError("QA403")));
    expect(await read(await routes[name].call())).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
  });
});

describe("GET /api/moderation/reports", () => {
  it.each([
    ["", null, 1],
    ["?status=all", null, 1],
    ["?status=open", "open", 1],
    ["?status=reviewing&page=3", "reviewing", 3],
    ["?status=resolved&page=1", "resolved", 1],
  ])("query %s sends p_status %s and p_page %i", async (query, status, page) => {
    const client = signedIn({ data: LIST, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await listRoute(request(`/api/moderation/reports${query}`)))).toEqual({ status: 200, body: LIST });
    expect(client.rpc).toHaveBeenCalledWith("list_reports", { p_status: status, p_page: page });
  });

  it.each(["?status=closed", "?page=0", "?page=-1", "?page=1.5", "?page=abc", "?page="])("rejects %s", async (query) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await listRoute(request(`/api/moderation/reports${query}`)))).toMatchObject({
      status: 400,
      body: { error: { code: "invalid_request" } },
    });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("GET /api/moderation/reports/:id", () => {
  it("reads a report", async () => {
    const client = signedIn({ data: REPORT, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await getRoute(request(`/api/moderation/reports/${REPORT_ID}`), reportParams()))).toEqual({ status: 200, body: REPORT });
    expect(client.rpc).toHaveBeenCalledWith("get_report", { p_report_id: REPORT_ID });
  });

  it("treats a malformed report ID as unknown", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await read(await getRoute(request("/api/moderation/reports/abc"), params({ id: "abc" })));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_report" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps QA477 to 404 unknown_report", async () => {
    createClient.mockResolvedValue(signedIn(rpcError("QA477")));
    const response = await read(await getRoute(request(`/api/moderation/reports/${REPORT_ID}`), reportParams()));
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_report" } } });
  });
});

describe("PATCH /api/moderation/reports/:id", () => {
  it("updates status and a trimmed note", async () => {
    const client = signedIn({ data: REPORT, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await patch({ ...update, resolutionNote: "  Spoke to the host " }))).toEqual({ status: 200, body: REPORT });
    expect(client.rpc).toHaveBeenCalledWith("update_report", {
      p_report_id: REPORT_ID,
      p_status: "resolved",
      p_note: "Spoke to the host",
      p_version: 2,
      p_request_id: REQUEST_ID,
    });
  });

  it("passes a null note through", async () => {
    const client = signedIn({ data: REPORT, error: null });
    createClient.mockResolvedValue(client);
    expect((await read(await patch({ ...update, resolutionNote: null }))).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("update_report", expect.objectContaining({ p_note: null }));
  });

  it.each([
    ["an unknown status", { ...update, status: "closed" }],
    ["a note that is too long", { ...update, resolutionNote: "x".repeat(1001) }],
    ["a missing note", { status: "open", version: 2, requestId: REQUEST_ID }],
    ["a missing version", { ...update, version: undefined }],
    ["a bad request ID", { ...update, requestId: "nope" }],
    ["extra fields", { ...update, reporterId: REQUEST_ID }],
  ])("rejects %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await patch(body))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("treats a malformed report ID as unknown", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await patch(update, undefined, "abc"))).toMatchObject({ status: 404, body: { error: { code: "unknown_report" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["QA409", 409, "stale_version"],
    ["QA477", 404, "unknown_report"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    createClient.mockResolvedValue(signedIn(rpcError(sqlstate)));
    expect(await read(await patch(update))).toMatchObject({ status, body: { error: { code } } });
  });
});

describe("POST /api/moderation/actions", () => {
  it("applies an action and returns 204 with no-store", async () => {
    const client = signedIn({ data: null, error: null });
    createClient.mockResolvedValue(client);
    const response = await act({ ...action, note: "  Fake event  " });
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("");
    expect(client.rpc).toHaveBeenCalledWith("moderation_action", {
      p_report_id: REPORT_ID,
      p_action: "hide_event",
      p_note: "Fake event",
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["an unknown action", { ...action, action: "ban" }],
    ["a short note", { ...action, note: "  ok  " }],
    ["a long note", { ...action, note: "x".repeat(1001) }],
    ["a bad report ID", { ...action, reportId: "abc" }],
    ["extra fields", { ...action, targetId: "late-night-chai" }],
  ])("rejects %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect(await read(await act(body))).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["QA477", 404, "unknown_report"],
    ["QA400", 400, "invalid_request"],
  ])("maps %s to %i %s", async (sqlstate, status, code) => {
    createClient.mockResolvedValue(signedIn(rpcError(sqlstate)));
    expect(await read(await act(action))).toMatchObject({ status, body: { error: { code } } });
  });
});
