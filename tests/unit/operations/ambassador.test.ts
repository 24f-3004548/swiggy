import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Ambassador route contracts with a fake Supabase client. Role and campus
 * scope are enforced by the database functions.
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { POST as escalationsRoute } from "../../../src/app/api/ambassador/escalations/route";
import { POST as feedbackRoute } from "../../../src/app/api/ambassador/feedback/route";
import { GET as metricsRoute } from "../../../src/app/api/ambassador/metrics/route";
import { GET as onboardingRoute } from "../../../src/app/api/ambassador/onboarding/route";
import { PATCH as taskRoute } from "../../../src/app/api/ambassador/onboarding/[id]/route";

const ORIGIN = "http://localhost:3000";
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";

function request(path: string, init: { method?: string; body?: unknown; origin?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json", origin: init.origin ?? ORIGIN });
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function signedIn(result: { data: unknown; error: unknown } = { data: {}, error: null }) {
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "a0000000-0000-4000-8000-00000000000b" } }, error: null })),
    },
    rpc: vi.fn(async () => result),
  };
}

const taskCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const read = async (response: Response) => ({ status: response.status, body: await response.json() });

beforeEach(() => createClient.mockReset());

describe("GET /api/ambassador/onboarding", () => {
  it("returns the onboarding checklist", async () => {
    const onboarding = { campus: { id: "iitb", name: "IIT Bombay" }, hubs: [], tasks: [] };
    const client = signedIn({ data: onboarding, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await onboardingRoute())).toEqual({ status: 200, body: onboarding });
    expect(client.rpc).toHaveBeenCalledWith("ambassador_onboarding", {});
  });

  it("needs accounts, sign-in and the ambassador role", async () => {
    createClient.mockResolvedValue(null);
    expect((await onboardingRoute()).status).toBe(503);
    createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) } });
    expect((await onboardingRoute()).status).toBe(401);
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "Campus ambassadors only." } }));
    expect(await read(await onboardingRoute())).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
  });
});

describe("PATCH /api/ambassador/onboarding/[id]", () => {
  const body = { done: true, version: 2, requestId: REQUEST_ID };

  it("calls ambassador_set_task", async () => {
    const task = { id: "signage", label: "Signage", detail: "", done: true, version: 3 };
    const client = signedIn({ data: task, error: null });
    createClient.mockResolvedValue(client);
    const response = await read(await taskRoute(request("/api/ambassador/onboarding/signage", { method: "PATCH", body }), taskCtx("signage")));
    expect(response).toEqual({ status: 200, body: task });
    expect(client.rpc).toHaveBeenCalledWith("ambassador_set_task", {
      p_task_id: "signage",
      p_done: true,
      p_version: 2,
      p_request_id: REQUEST_ID,
    });
  });

  it("validates the body and id", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    for (const bad of [{ ...body, done: "yes" }, { ...body, version: 0 }, { ...body, extra: 1 }, { done: true, version: 2 }]) {
      expect((await taskRoute(request("/api/ambassador/onboarding/signage", { method: "PATCH", body: bad }), taskCtx("signage"))).status).toBe(400);
    }
    expect((await taskRoute(request("/api/ambassador/onboarding/x", { method: "PATCH", body }), taskCtx("Bad Id!"))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["QA450", 404, "unknown_entity"],
    ["QA409", 409, "stale_version"],
    ["QA403", 403, "forbidden"],
  ])("maps %s to %i", async (code, status, apiCode) => {
    createClient.mockResolvedValue(signedIn({ data: null, error: { code, message: "x" } }));
    expect(
      await read(await taskRoute(request("/api/ambassador/onboarding/signage", { method: "PATCH", body }), taskCtx("signage"))),
    ).toMatchObject({ status, body: { error: { code: apiCode } } });
  });

  it("rejects cross-origin requests", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    const response = await taskRoute(
      request("/api/ambassador/onboarding/signage", { method: "PATCH", body, origin: "https://evil.example" }),
      taskCtx("signage"),
    );
    expect(response.status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("POST /api/ambassador/feedback", () => {
  const body = { hubId: "gate-2", category: "signage", rating: 4, note: "Sign hidden by a tree.", requestId: REQUEST_ID };

  it("records feedback with 201", async () => {
    const client = signedIn({ data: { id: "f1" }, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await feedbackRoute(request("/api/ambassador/feedback", { body })))).toEqual({ status: 201, body: { id: "f1" } });
    expect(client.rpc).toHaveBeenCalledWith("ambassador_feedback", {
      p_hub_id: "gate-2",
      p_category: "signage",
      p_rating: 4,
      p_note: "Sign hidden by a tree.",
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["rating 0", { ...body, rating: 0 }],
    ["rating 6", { ...body, rating: 6 }],
    ["rating 2.5", { ...body, rating: 2.5 }],
    ["an unknown category", { ...body, category: "food" }],
    ["a long note", { ...body, note: "x".repeat(1001) }],
    ["a missing request ID", { ...body, requestId: undefined }],
    ["extra fields", { ...body, campusId: "iitb" }],
  ])("rejects %s", async (_label, bad) => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await feedbackRoute(request("/api/ambassador/feedback", { body: bad }))).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests and maps an unknown hub", async () => {
    createClient.mockResolvedValue(signedIn());
    expect((await feedbackRoute(request("/api/ambassador/feedback", { body, origin: "https://evil.example" }))).status).toBe(403);
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA404", message: "That hub could not be found." } }));
    expect((await feedbackRoute(request("/api/ambassador/feedback", { body }))).status).toBe(404);
  });
});

describe("POST /api/ambassador/escalations", () => {
  const body = { hubId: "gate-2", severity: "medium", summary: "Queue past the gate", requestId: REQUEST_ID };

  it("opens an incident with 201", async () => {
    const incident = { id: "i1", title: "Queue past the gate", source: "ambassador" };
    const client = signedIn({ data: incident, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await escalationsRoute(request("/api/ambassador/escalations", { body })))).toEqual({ status: 201, body: incident });
    expect(client.rpc).toHaveBeenCalledWith("ambassador_escalate", {
      p_hub_id: "gate-2",
      p_severity: "medium",
      p_summary: "Queue past the gate",
      p_request_id: REQUEST_ID,
    });
  });

  it("validates the summary and severity", async () => {
    const client = signedIn();
    createClient.mockResolvedValue(client);
    for (const bad of [{ ...body, summary: "no" }, { ...body, summary: "x".repeat(161) }, { ...body, severity: "urgent" }]) {
      expect((await escalationsRoute(request("/api/ambassador/escalations", { body: bad }))).status).toBe(400);
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps QA403 to 403 and rejects cross-origin requests", async () => {
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "x" } }));
    expect((await escalationsRoute(request("/api/ambassador/escalations", { body }))).status).toBe(403);
    const client = signedIn();
    createClient.mockResolvedValue(client);
    expect((await escalationsRoute(request("/api/ambassador/escalations", { body, origin: "https://evil.example" }))).status).toBe(403);
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("GET /api/ambassador/metrics", () => {
  it("returns aggregate metrics", async () => {
    const metrics = { campusName: "IIT Bombay", generatedAt: "2026-12-22T10:00:00Z", suppressedBelow: 3, metrics: [] };
    const client = signedIn({ data: metrics, error: null });
    createClient.mockResolvedValue(client);
    expect(await read(await metricsRoute())).toEqual({ status: 200, body: metrics });
    expect(client.rpc).toHaveBeenCalledWith("ambassador_metrics", {});
  });

  it("maps QA403 to 403", async () => {
    createClient.mockResolvedValue(signedIn({ data: null, error: { code: "QA403", message: "x" } }));
    expect((await metricsRoute()).status).toBe(403);
  });
});
