import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Profile and appearance routes with a fake Supabase client. SQL behaviour is in supabase/tests/database. */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as getProfileRoute, PATCH as patchProfile } from "../../../src/app/api/profile/route";
import { PUT as putPreferences } from "../../../src/app/api/preferences/route";
import { GET as getSession } from "../../../src/app/api/session/route";

const ORIGIN = "http://localhost:3000";
const USER = { id: "a0000000-0000-4000-8000-00000000000a", app_metadata: {}, user_metadata: { full_name: "Real Person", role: "admin" } };
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";

const PROFILE = {
  displayName: "Tara M.", avatarId: "avatar-3", institutionId: "tiss-mumbai", campusId: "tiss-main", hubId: "tiss-main-gate",
  dietary: null, budgetPaise: 15000, language: "en", theme: "system",
  notifications: { reservationUpdates: true, orderUpdates: true, routineReminders: true }, version: 2, updatedAt: "2026-12-22T10:00:00.000Z",
};

type RpcResult = { data: unknown; error: { code: string; message: string } | null };

function client(rpc: (name: string) => RpcResult, profileRow: unknown = null) {
  const table = (name: string) => {
    const result =
      name === "student_profiles"
        ? { data: profileRow, error: null }
        : { data: { campus_id: "tiss-main", hub_id: "tiss-main-gate", dietary: null, budget_paise: null }, error: null };
    const chain = {
      select: () => chain, eq: () => chain, upsert: () => chain,
      maybeSingle: async () => result, single: async () => result,
    };
    return chain;
  };
  return {
    auth: { getUser: vi.fn(async () => ({ data: { user: USER }, error: null })) },
    rpc: vi.fn(async (name: string) => rpc(name)),
    from: vi.fn(table),
  };
}

function request(method: string, body?: unknown, origin = ORIGIN) {
  return new NextRequest(`${ORIGIN}/api/profile`, {
    method,
    headers: { "content-type": "application/json", origin },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const read = async (response: Response) => ({ status: response.status, body: await response.json() });

beforeEach(() => createClient.mockReset());

describe("GET /api/profile", () => {
  it("needs accounts and sign-in", async () => {
    createClient.mockResolvedValue(null);
    expect((await getProfileRoute()).status).toBe(503);
    createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null }, error: {} }) } });
    expect((await getProfileRoute()).status).toBe(401);
  });

  it("returns the owner's profile", async () => {
    const fake = client(() => ({ data: PROFILE, error: null }));
    createClient.mockResolvedValue(fake);
    expect(await read(await getProfileRoute())).toEqual({ status: 200, body: PROFILE });
    expect(fake.rpc).toHaveBeenCalledWith("get_profile", {});
  });
});

describe("PATCH /api/profile", () => {
  it("sends only the changed fields", async () => {
    const fake = client(() => ({ data: PROFILE, error: null }));
    createClient.mockResolvedValue(fake);
    const response = await patchProfile(request("PATCH", { theme: "dark", notifications: { routineReminders: false }, version: 2, requestId: REQUEST_ID }));
    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledWith("update_profile", {
      p_patch: { theme: "dark", notifications: { routineReminders: false } },
      p_version: 2,
      p_request_id: REQUEST_ID,
    });
  });

  it.each([
    ["a role field", { role: "admin" }],
    ["app metadata", { appMetadata: { role: "admin" } }],
    ["a role-like name", { displayName: "Campus Admin" }],
    ["an organisation name", { displayName: "TISS Official" }],
    ["digits in a name", { displayName: "R2D2" }],
    ["an unknown avatar", { avatarId: "avatar-12" }],
    ["an unknown theme", { theme: "sepia" }],
    ["an unknown language", { language: "fr" }],
    ["an off-list budget", { budgetPaise: 12345 }],
    ["nothing to change", {}],
  ])("rejects %s", async (_label, fields) => {
    const fake = client(() => ({ data: PROFILE, error: null }));
    createClient.mockResolvedValue(fake);
    const response = await patchProfile(request("PATCH", { ...fields, version: 2, requestId: REQUEST_ID }));
    expect(response.status).toBe(400);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("accepts names in other scripts", async () => {
    createClient.mockResolvedValue(client(() => ({ data: PROFILE, error: null })));
    expect((await patchProfile(request("PATCH", { displayName: "तारा मेनन", version: 2, requestId: REQUEST_ID }))).status).toBe(200);
  });

  it("returns the current profile on a version conflict", async () => {
    createClient.mockResolvedValue(
      client((name) => (name === "update_profile" ? { data: null, error: { code: "QA409", message: "Your profile changed elsewhere." } } : { data: PROFILE, error: null })),
    );
    const { status, body } = await read(await patchProfile(request("PATCH", { language: "hi", version: 1, requestId: REQUEST_ID })));
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: { code: "stale_version" }, current: PROFILE });
  });

  it("rejects cross-site requests", async () => {
    createClient.mockResolvedValue(client(() => ({ data: PROFILE, error: null })));
    expect((await patchProfile(request("PATCH", { theme: "dark", version: 2, requestId: REQUEST_ID }, "https://evil.test"))).status).toBe(403);
  });
});

describe("appearance through preferences", () => {
  it("syncs language and theme only when sent", async () => {
    const fake = client(() => ({ data: null, error: null }), { display_name: null, language: "hi", theme: "dark" });
    createClient.mockResolvedValue(fake);
    const body = { campusId: "tiss-main", hubId: "tiss-main-gate", dietary: null, budgetPaise: null, theme: "dark" };
    const response = await putPreferences(new NextRequest(`${ORIGIN}/api/preferences`, {
      method: "PUT", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body),
    }));
    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledWith("set_appearance", { p_language: null, p_theme: "dark" });
    expect(await response.json()).toMatchObject({ theme: "dark", language: "hi" });

    fake.rpc.mockClear();
    await putPreferences(new NextRequest(`${ORIGIN}/api/preferences`, {
      method: "PUT", headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ campusId: "tiss-main", hubId: "tiss-main-gate", dietary: null, budgetPaise: null }),
    }));
    expect(fake.rpc).not.toHaveBeenCalledWith("set_appearance", expect.anything());
  });
});

describe("session display name", () => {
  it("comes from the profile, never from sign-up metadata", async () => {
    const empty = { roles: [], campusIds: [], hubIds: [], restaurantIds: [] };
    createClient.mockResolvedValue(client(() => ({ data: empty, error: null }), { display_name: null, language: "en", theme: "system" }));
    const { body } = await read(await getSession());
    expect(body.displayName).toBeNull();
    expect(JSON.stringify(body)).not.toContain("Real Person");
    expect(body.role).toBe("student");

    createClient.mockResolvedValue(client(() => ({ data: empty, error: null }), { display_name: "Tara M.", language: "en", theme: "system" }));
    expect((await read(await getSession())).body.displayName).toBe("Tara M.");
  });
});
