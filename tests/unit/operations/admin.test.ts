import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Campus administration route contracts with a fake Supabase client. Role,
 * scope, versioning and audit are proven against the database functions in
 * supabase/migrations/*_campus_administration.sql.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as listRoute, POST as createRoute } from "../../../src/app/api/admin/[entity]/route";
import { PATCH as patchRoute } from "../../../src/app/api/admin/[entity]/[id]/route";
import { GET as auditRoute } from "../../../src/app/api/admin/audit/route";
import { GET as maintenanceRoute } from "../../../src/app/api/admin/maintenance/route";

const ORIGIN = "http://localhost:3000";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
const ROW_ID = "5c1d2e3f-4a5b-4c6d-8e7f-a0b1c2d3e4f5";

function request(path: string, init: { method?: string; body?: unknown; origin?: string | null } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  const method = init.method ?? "GET";
  if (method !== "GET" && init.origin !== null) headers.set("origin", init.origin ?? ORIGIN);
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function signedIn(result: { data: unknown; error: unknown } = { data: {}, error: null }) {
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "a0000000-0000-4000-8000-00000000000a" } }, error: null })),
    },
    rpc: vi.fn(async () => result),
  };
}

const ctx = (entity: string) => ({ params: Promise.resolve({ entity }) });
const idCtx = (entity: string, id: string) => ({ params: Promise.resolve({ entity, id }) });

const read = async (response: Response) => ({ status: response.status, body: await response.json() });

beforeEach(() => createClient.mockReset());

describe("GET /api/admin/[entity]", () => {
  it("needs accounts and a signed-in user", async () => {
    createClient.mockResolvedValue(null);
    expect((await listRoute(request("/api/admin/hubs"), ctx("hubs"))).status).toBe(503);
    createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) } });
    expect((await listRoute(request("/api/admin/hubs"), ctx("hubs"))).status).toBe(401);
  });

  it("rejects unknown entities with 404", async () => {
    createClient.mockResolvedValue(signedIn());
    expect(await read(await listRoute(request("/api/admin/users"), ctx("users")))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_entity" } },
    });
  });

  it("passes every filter to admin_list and nulls for absent ones", async () => {
    const page = { items: [], total: 0, page: 2, pageSize: 10 };
    const client = signedIn({ data: page, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(
      await listRoute(
        request("/api/admin/hubs?q=gate&status=open&sort=name&dir=desc&page=2&pageSize=10"),
        ctx("hubs"),
      ),
    );
    expect(response).toEqual({ status: 200, body: page });
    expect(client.rpc).toHaveBeenCalledWith("admin_list", {
      p_entity: "hubs",
      p_q: "gate",
      p_status: "open",
      p_sort: "name",
      p_dir: "desc",
      p_page: 2,
      p_page_size: 10,
    });

    await listRoute(request("/api/admin/fee-rules"), ctx("fee-rules"));
    expect(client.rpc).toHaveBeenLastCalledWith("admin_list", {
      p_entity: "fee-rules",
      p_q: null,
      p_status: null,
      p_sort: null,
      p_dir: null,
      p_page: null,
      p_page_size: null,
    });
  });

  it.each([
    ["a long search", "q=" + "x".repeat(81)],
    ["an unknown status", "status=live"],
    ["a sort with symbols", "sort=name;drop"],
    ["a bad direction", "dir=up"],
    ["page 0", "page=0"],
    ["page size 101", "pageSize=101"],
    ["unknown parameters", "limit=5"],
  ])("rejects %s", async (_label, query) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await listRoute(request(`/api/admin/hubs?${query}`), ctx("hubs"))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps QA403 to 403", async () => {
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "Campus administrators only." } }));
    expect(await read(await listRoute(request("/api/admin/campuses"), ctx("campuses")))).toMatchObject({
      status: 403,
      body: { error: { code: "forbidden" } },
    });
  });
});

describe("POST /api/admin/[entity]", () => {
  const feeRule = { name: "Winter", schedulePaise: [4000, 2000, 1500, 1000], effectiveFrom: "2027-01-01T00:00:00Z", requestId: REQUEST_ID };
  const incident = { title: "Hub flooded", hubId: "gate-2", severity: "high", requestId: REQUEST_ID };

  it("creates fee rules with 201", async () => {
    const client = signedIn({ data: { id: ROW_ID, name: "Winter" }, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(await createRoute(request("/api/admin/fee-rules", { method: "POST", body: feeRule }), ctx("fee-rules")));
    expect(response).toEqual({ status: 201, body: { id: ROW_ID, name: "Winter" } });
    expect(client.rpc).toHaveBeenCalledWith("admin_create_fee_rule", {
      p_campus_id: null,
      p_name: "Winter",
      p_schedule: [4000, 2000, 1500, 1000],
      p_effective_from: "2027-01-01T00:00:00Z",
      p_request_id: REQUEST_ID,
    });
  });

  it("creates incidents with 201", async () => {
    const client = signedIn({ data: { id: ROW_ID }, error: null });
    createClient.mockResolvedValue(client);
    const response = await createRoute(request("/api/admin/incidents", { method: "POST", body: incident }), ctx("incidents"));
    expect(response.status).toBe(201);
    expect(client.rpc).toHaveBeenCalledWith("admin_create_incident", {
      p_hub_id: "gate-2",
      p_title: "Hub flooded",
      p_severity: "high",
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["an increasing schedule", { ...feeRule, schedulePaise: [1000, 2000, 1500, 1000] }],
    ["three amounts", { ...feeRule, schedulePaise: [3000, 2000, 1000] }],
    ["an amount over 20000", { ...feeRule, schedulePaise: [20001, 2000, 1500, 1000] }],
    ["fractional paise", { ...feeRule, schedulePaise: [4000, 2000, 1500.5, 1000] }],
    ["a long name", { ...feeRule, name: "x".repeat(81) }],
    ["a blank name", { ...feeRule, name: "   " }],
    ["a bad date", { ...feeRule, effectiveFrom: "tomorrow" }],
    ["a malformed campus id", { ...feeRule, campusId: "Not A Campus" }],
  ])("rejects a fee rule with %s", async (_label, body) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await createRoute(request("/api/admin/fee-rules", { method: "POST", body }), ctx("fee-rules"))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("passes a chosen campus to the database, which checks the admin's scope", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    await createRoute(request("/api/admin/fee-rules", { method: "POST", body: { ...feeRule, campusId: "quad-north-campus" } }), ctx("fee-rules"));
    expect(client.rpc).toHaveBeenCalledWith("admin_create_fee_rule", expect.objectContaining({ p_campus_id: "quad-north-campus" }));
  });

  it("rejects short incident titles and unknown severities", async () => {
    createClient.mockResolvedValue(signedIn());
    for (const body of [{ ...incident, title: "ab" }, { ...incident, severity: "critical" }]) {
      expect((await createRoute(request("/api/admin/incidents", { method: "POST", body }), ctx("incidents"))).status).toBe(400);
    }
  });

  it("does not create other entities", async () => {
    createClient.mockResolvedValue(signedIn());
    expect((await createRoute(request("/api/admin/hubs", { method: "POST", body: {} }), ctx("hubs"))).status).toBe(400);
    expect((await createRoute(request("/api/admin/users", { method: "POST", body: {} }), ctx("users"))).status).toBe(404);
  });

  it("rejects cross-origin requests", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await createRoute(
      request("/api/admin/fee-rules", { method: "POST", body: feeRule, origin: "https://evil.example" }),
      ctx("fee-rules"),
    );
    expect(response.status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/admin/[entity]/[id]", () => {
  const base = { version: 3, requestId: REQUEST_ID };

  it("sends only the provided editable fields to admin_update", async () => {
    const row = { id: "gate-2", version: 4 };
    const client = signedIn({ data: row, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(
      await patchRoute(
        request("/api/admin/hubs/gate-2", { method: "PATCH", body: { ...base, name: "  Gate 2  ", bagCapacity: 40 } }),
        idCtx("hubs", "gate-2"),
      ),
    );
    expect(response).toEqual({ status: 200, body: row });
    expect(client.rpc).toHaveBeenCalledWith("admin_update", {
      p_entity: "hubs",
      p_id: "gate-2",
      p_patch: { name: "Gate 2", bagCapacity: 40 },
      p_version: 3,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["campuses", "iitb", { name: "IIT Bombay", city: "Mumbai", status: "paused" }],
    ["hubs", "gate-2", { status: "closed", accessible: false }],
    ["restaurants", "tiss-main:dosa-point", { status: "paused", prepMinutes: 25 }],
    ["fee-rules", ROW_ID, { status: "active", schedulePaise: [4000, 4000, 2000, 0], effectiveFrom: "2027-01-01T05:30:00+05:30" }],
    ["flags", "iitb:zero_wait", { status: "on", rolloutPercent: 0 }],
    ["capacity", ROW_ID, { status: "paused", prepCapacity: 0, riderCapacity: 200 }],
    ["incidents", ROW_ID, { status: "resolved", severity: "low" }],
  ])("accepts a valid %s patch", async (entity, id, fields) => {
    const client = signedIn({ data: { id }, error: null });
    createClient.mockResolvedValue(client);
    const response = await patchRoute(request(`/api/admin/${entity}/${id}`, { method: "PATCH", body: { ...base, ...fields } }), idCtx(entity, id));
    expect(response.status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith("admin_update", expect.objectContaining({ p_entity: entity, p_id: id, p_patch: fields }));
  });

  it.each([
    ["campuses", "iitb", { hubCount: 4 }],
    ["hubs", "gate-2", { campusId: "other" }],
    ["hubs", "gate-2", { bagCapacity: 0 }],
    ["hubs", "gate-2", { bagCapacity: 1001 }],
    ["restaurants", "tiss-main:dosa-point", { name: "Renamed" }],
    ["restaurants", "dosa-point", { status: "paused" }],
    ["restaurants", "tiss-main:dosa-point:extra", { status: "paused" }],
    ["restaurants", "tiss-main:dosa-point", { prepMinutes: 181 }],
    ["fee-rules", ROW_ID, { schedulePaise: [1000, 2000, 3000, 4000] }],
    ["fee-rules", ROW_ID, { name: "x".repeat(81) }],
    ["fee-rules", ROW_ID, { effectiveFrom: "2027-01-01" }],
    ["flags", "iitb:zero_wait", { rolloutPercent: 101 }],
    ["flags", "iitb:zero_wait", { description: "edited" }],
    ["capacity", ROW_ID, { prepCapacity: 201 }],
    ["capacity", ROW_ID, { reserved: 0 }],
    ["incidents", ROW_ID, { source: "admin" }],
    ["incidents", ROW_ID, { status: "closed" }],
    ["campuses", "iitb", { status: "deleted" }],
    ["campuses", "iitb", { city: "x".repeat(121) }],
  ])("rejects a %s patch of %j", async (entity, id, fields) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await patchRoute(request(`/api/admin/${entity}/${id}`, { method: "PATCH", body: { ...base, ...fields } }), idCtx(entity, id));
    expect(response.status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("needs at least one field, a version and a request ID", async () => {
    createClient.mockResolvedValue(signedIn());
    for (const body of [base, { name: "x", requestId: REQUEST_ID }, { name: "x", version: 1 }, { ...base, name: "x", version: 0 }]) {
      expect((await patchRoute(request("/api/admin/hubs/gate-2", { method: "PATCH", body }), idCtx("hubs", "gate-2"))).status).toBe(400);
    }
  });

  it.each([
    ["flags", "zero_wait"],
    ["flags", "iitb:unknown_flag"],
    ["flags", "IITB:zero_wait"],
    ["capacity", "gate-2"],
    ["fee-rules", "rule-1"],
    ["incidents", "not-a-uuid"],
    ["hubs", ROW_ID.toUpperCase()],
    ["campuses", "IIT Bombay"],
  ])("rejects a malformed %s id %s", async (entity, id) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await patchRoute(
      request(`/api/admin/${entity}/${encodeURIComponent(id)}`, { method: "PATCH", body: { ...base, status: "on" } }),
      idCtx(entity, id),
    );
    expect(response.status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects unknown entities with 404", async () => {
    createClient.mockResolvedValue(signedIn());
    expect((await patchRoute(request("/api/admin/users/x", { method: "PATCH", body: base }), idCtx("users", "x"))).status).toBe(404);
  });

  it.each([
    ["QA403", 403, "forbidden"],
    ["QA450", 404, "unknown_entity"],
    ["QA409", 409, "stale_version"],
  ])("maps %s to %i", async (code, status, apiCode) => {
    createClient.mockResolvedValue(signedIn({ data: null, error: { code, message: "Safe message." } }));
    const response = await read(
      await patchRoute(request("/api/admin/hubs/gate-2", { method: "PATCH", body: { ...base, status: "open" } }), idCtx("hubs", "gate-2")),
    );
    expect(response).toEqual({ status, body: { error: { code: apiCode, message: "Safe message." } } });
  });

  it("rejects cross-origin requests", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await patchRoute(
      request("/api/admin/hubs/gate-2", { method: "PATCH", body: { ...base, status: "open" }, origin: "https://evil.example" }),
      idCtx("hubs", "gate-2"),
    );
    expect(response.status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("needs accounts and a signed-in user", async () => {
    createClient.mockResolvedValue(null);
    const body = { ...base, status: "open" };
    expect((await patchRoute(request("/api/admin/hubs/gate-2", { method: "PATCH", body }), idCtx("hubs", "gate-2"))).status).toBe(503);
    createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) } });
    expect((await patchRoute(request("/api/admin/hubs/gate-2", { method: "PATCH", body }), idCtx("hubs", "gate-2"))).status).toBe(401);
  });
});

describe("GET /api/admin/audit", () => {
  it("calls admin_audit with the filters", async () => {
    const page = { items: [], total: 0, page: 1, pageSize: 20 };
    const client = signedIn({ data: page, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await auditRoute(request("/api/admin/audit?entityId=iitb:zero_wait&page=1&pageSize=20")))).toEqual({
      status: 200,
      body: page,
    });
    expect(client.rpc).toHaveBeenCalledWith("admin_audit", { p_entity_id: "iitb:zero_wait", p_page: 1, p_page_size: 20 });
    await auditRoute(request("/api/admin/audit"));
    expect(client.rpc).toHaveBeenLastCalledWith("admin_audit", { p_entity_id: null, p_page: null, p_page_size: null });
  });

  it("validates filters and maps QA403", async () => {
    createClient.mockResolvedValue(signedIn());
    expect((await auditRoute(request("/api/admin/audit?pageSize=500"))).status).toBe(400);
    expect((await auditRoute(request("/api/admin/audit?entityId=%27%3B"))).status).toBe(400);
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "x" } }));
    expect((await auditRoute(request("/api/admin/audit"))).status).toBe(403);
  });
});

describe("GET /api/admin/maintenance", () => {
  it("returns the maintenance status", async () => {
    const status = {
      lastRunAt: "2026-12-22T10:00:00.000Z",
      lastFailures: 0,
      scheduler: true,
      stalledPools: 0,
      stalledCheckouts: 1,
      serverTime: "2026-12-22T10:00:30.000Z",
    };
    const client = signedIn({ data: status, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await maintenanceRoute())).toEqual({ status: 200, body: status });
    expect(client.rpc).toHaveBeenCalledWith("maintenance_status", {});
  });

  it("needs accounts, sign-in and an administrator", async () => {
    createClient.mockResolvedValue(null);
    expect((await maintenanceRoute()).status).toBe(503);
    createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) } });
    expect((await maintenanceRoute()).status).toBe(401);
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "Administrators only." } }));
    expect((await maintenanceRoute()).status).toBe(403);
  });
});
