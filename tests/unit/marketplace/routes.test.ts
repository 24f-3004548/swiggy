import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Route handler tests with the Supabase client replaced by a fake. They cover
 * HTTP contracts, validation and error mapping. Row Level Security and the
 * replace_cart transaction are proven separately by supabase/tests (pgTAP).
 */

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET as getCatalog } from "../../../src/app/api/catalog/route";
import { GET as getCart, PUT as putCart } from "../../../src/app/api/cart/route";
import { PUT as putPreferences } from "../../../src/app/api/preferences/route";
import {
  DELETE as deleteSession,
  GET as getSession,
  POST as postSession,
} from "../../../src/app/api/session/route";

const ORIGIN = "http://localhost:3000";
const USER = { id: "00000000-0000-4000-8000-00000000000a" };

type Result = { data: unknown; error: unknown };

/** Minimal chainable stand-in for the PostgREST query builder. */
function fakeClient(options: {
  user?: typeof USER | null;
  tables?: Record<string, Result>;
  rpc?: Result;
  signIn?: { data: { user: unknown }; error: unknown };
}) {
  const builder = (result: Result) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "order", "upsert"]) {
      chain[method] = () => chain;
    }
    chain.maybeSingle = async () => result;
    chain.single = async () => result;
    chain.then = (resolve: (value: Result) => unknown) => resolve(result);
    return chain;
  };
  return {
    auth: {
      getUser: vi.fn(async () =>
        options.user
          ? { data: { user: options.user }, error: null }
          : { data: { user: null }, error: { message: "no session" } },
      ),
      signInWithPassword: vi.fn(
        async () => options.signIn ?? { data: { user: null }, error: { status: 400 } },
      ),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: vi.fn((table: string) => builder(options.tables?.[table] ?? { data: null, error: null })),
    rpc: vi.fn(async () => options.rpc ?? { data: null, error: null }),
  };
}

function request(path: string, init: { method?: string; body?: unknown; origin?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (init.origin !== undefined) headers.set("origin", init.origin);
  return new NextRequest(`${ORIGIN}${path}`, {
    method: init.method ?? "GET",
    headers,
    body:
      init.body === undefined
        ? undefined
        : typeof init.body === "string"
          ? init.body
          : JSON.stringify(init.body),
  });
}

async function read(response: Response) {
  return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
}

const cartBody = { hubId: "gate-2", version: 0, lines: [{ itemId: "masala-dosa", quantity: 1 }] };
const prefsBody = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };

beforeEach(() => {
  createClient.mockReset();
});

describe("demo mode without Supabase configuration", () => {
  beforeEach(() => {
    createClient.mockResolvedValue(null);
  });

  it("reports a demo session", async () => {
    expect(await read(await getSession())).toEqual({
      status: 200,
      body: { mode: "demo", signedIn: false, preferences: null, userId: null, role: null, roles: [], scope: null, displayName: null },
      cache: "private, no-store",
    });
    expect((await read(await deleteSession(request("/api/session", { method: "DELETE" })))).body).toEqual({
      mode: "demo",
      signedIn: false,
      preferences: null,
      userId: null,
      role: null,
      roles: [],
      scope: null,
      displayName: null,
    });
  });

  it("serves the simulated catalog by hub", async () => {
    const gate = await read(await getCatalog(request("/api/catalog?hubId=gate-2")));
    expect(gate.status).toBe(200);
    expect(gate.body.restaurants.map((r: { id: string }) => r.id)).toContain("midnight-biryani");
    expect(gate.body.items.find((i: { id: string }) => i.id === "spicy-paneer-rice-bowl")).toMatchObject({
      pricePaise: 12900,
      available: true,
    });

    expect((await read(await getCatalog(request("/api/catalog?hubId=hostel-b")))).body).toEqual({
      restaurants: [],
      items: [],
    });
  });

  it("rejects missing, malformed and unknown hubs", async () => {
    expect((await read(await getCatalog(request("/api/catalog")))).status).toBe(400);
    expect((await read(await getCatalog(request("/api/catalog?hubId=Gate%202")))).status).toBe(400);
    expect(await read(await getCatalog(request("/api/catalog?hubId=gate-9")))).toMatchObject({
      status: 404,
      body: { error: { code: "unknown_hub" } },
    });
  });

  it("keeps carts, preferences and sign-in off the server", async () => {
    for (const response of [
      await getCart(request("/api/cart?hubId=gate-2")),
      await putCart(request("/api/cart", { method: "PUT", body: cartBody })),
      await putPreferences(request("/api/preferences", { method: "PUT", body: prefsBody })),
      await postSession(
        request("/api/session", { method: "POST", body: { email: "a@quad.test", password: "x" } }),
      ),
    ]) {
      expect(await read(response)).toMatchObject({
        status: 503,
        body: { error: { code: "accounts_unavailable" } },
      });
    }
  });
});

describe("accounts configured, signed out", () => {
  beforeEach(() => {
    createClient.mockResolvedValue(fakeClient({ user: null }));
  });

  it("reports a signed-out account session and serves the public catalog", async () => {
    expect((await read(await getSession())).body).toEqual({
      mode: "account",
      signedIn: false,
      preferences: null,
      userId: null,
      role: null,
      roles: [],
      scope: null,
      displayName: null,
    });
    expect((await read(await getCatalog(request("/api/catalog?hubId=gate-2")))).status).toBe(200);
  });

  it("requires sign-in for private routes", async () => {
    for (const response of [
      await getCart(request("/api/cart?hubId=gate-2")),
      await putCart(request("/api/cart", { method: "PUT", body: cartBody })),
      await putPreferences(request("/api/preferences", { method: "PUT", body: prefsBody })),
    ]) {
      expect(await read(response)).toMatchObject({
        status: 401,
        body: { error: { code: "unauthenticated" } },
      });
    }
  });

  it("rejects wrong credentials with generic copy", async () => {
    const response = await read(
      await postSession(
        request("/api/session", {
          method: "POST",
          body: { email: "student.a@quad.test", password: "wrong" },
          origin: ORIGIN,
        }),
      ),
    );
    expect(response).toMatchObject({ status: 401, body: { error: { code: "invalid_credentials" } } });
  });

  it("rejects malformed sign-in bodies", async () => {
    for (const body of [{ email: "not-an-email", password: "x" }, { email: "a@quad.test" }, "{"]) {
      const response = await read(await postSession(request("/api/session", { method: "POST", body })));
      expect(response.status).toBe(400);
    }
  });
});

describe("accounts configured, signed in", () => {
  it("returns the verified user ID for private browser-state scoping", async () => {
    const empty = { roles: [], campusIds: [], hubIds: [], restaurantIds: [] };
    createClient.mockResolvedValue(fakeClient({ user: USER, rpc: { data: empty, error: null } }));
    const response = await read(await getSession());
    expect(response.body).toMatchObject({
      mode: "account",
      signedIn: true,
      userId: USER.id,
      role: "student",
      roles: ["student"],
      scope: null,
    });
  });

  it("reports server-assigned operator roles and never reads user_metadata", async () => {
    const assigned = { roles: ["staff"], campusIds: ["quad-demo-campus"], hubIds: ["gate-2"], restaurantIds: [] };
    const client = fakeClient({
      user: { ...USER, user_metadata: { role: "admin" } } as typeof USER,
      rpc: { data: assigned, error: null },
    });
    createClient.mockResolvedValue(client);
    const response = await read(await getSession());
    expect(client.rpc).toHaveBeenCalledWith("my_roles", {});
    expect(response.body).toMatchObject({
      role: "staff",
      roles: ["student", "staff"],
      scope: { campusIds: ["quad-demo-campus"], hubIds: ["gate-2"], restaurantIds: [] },
    });
  });

  it("checks the actual loopback host after Next normalizes the request URL", async () => {
    createClient.mockResolvedValue(fakeClient({ user: USER }));
    for (const [origin, status] of [
      ["http://127.0.0.1:3000", 400],
      [ORIGIN, 403],
      ["http://127.0.0.1:4000", 403],
    ] as const) {
      const req = request("/api/session", { method: "POST", body: {}, origin });
      req.headers.set("host", "127.0.0.1:3000");
      expect((await postSession(req)).status).toBe(status);
    }
  });

  it("rejects cross-site mutations before touching data", async () => {
    const client = fakeClient({ user: USER });
    createClient.mockResolvedValue(client);
    const response = await read(
      await putCart(request("/api/cart", { method: "PUT", body: cartBody, origin: "https://evil.example" })),
    );
    expect(response).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects price tampering and malformed lines without calling the database", async () => {
    const client = fakeClient({ user: USER });
    createClient.mockResolvedValue(client);
    for (const body of [
      { ...cartBody, lines: [{ itemId: "masala-dosa", quantity: 1, pricePaise: 1 }] },
      { ...cartBody, quote: { totalPaise: 1 } },
      { ...cartBody, lines: [{ itemId: "masala-dosa", quantity: 0 }] },
      { ...cartBody, lines: [{ itemId: "masala-dosa", quantity: 2.5 }] },
      { ...cartBody, userId: "00000000-0000-4000-8000-00000000000b" },
      "not json",
    ]) {
      const response = await read(await putCart(request("/api/cart", { method: "PUT", body })));
      expect(response).toMatchObject({ status: 400, body: { error: { code: "invalid_request" } } });
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("sends only hub, version and lines to replace_cart; identity comes from the session", async () => {
    const client = fakeClient({ user: USER, rpc: { data: null, error: { code: "QA409", message: "x" } } });
    createClient.mockResolvedValue(client);
    await putCart(request("/api/cart", { method: "PUT", body: cartBody }));
    expect(client.rpc).toHaveBeenCalledWith("replace_cart", {
      p_hub_id: "gate-2",
      p_expected_version: 0,
      p_lines: cartBody.lines,
    });
  });

  it.each([
    ["QA409", 409, "stale_version"],
    ["QA421", 422, "unknown_item"],
    ["QA422", 422, "item_unavailable"],
    ["QA423", 422, "hub_not_served"],
    ["QA424", 422, "mixed_restaurants"],
    ["QA404", 404, "unknown_hub"],
    ["42501", 500, "internal_error"],
  ])("maps database error %s to %i %s", async (dbCode, status, code) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    createClient.mockResolvedValue(
      fakeClient({ user: USER, rpc: { data: null, error: { code: dbCode, message: "internal detail" } } }),
    );
    const response = await read(await putCart(request("/api/cart", { method: "PUT", body: cartBody })));
    expect(response).toMatchObject({ status, body: { error: { code } } });
    expect(JSON.stringify(response.body)).not.toContain("internal detail");
  });

  it("returns an empty cart with version 0 and a null quote before the first save", async () => {
    createClient.mockResolvedValue(
      fakeClient({
        user: USER,
        tables: { campus_hubs: { data: { id: "gate-2" }, error: null }, carts: { data: null, error: null } },
      }),
    );
    expect((await read(await getCart(request("/api/cart?hubId=gate-2")))).body).toEqual({
      hubId: "gate-2",
      restaurantId: null,
      lines: [],
      version: 0,
      quote: null,
    });
  });

  it("quotes a stored cart from database prices", async () => {
    createClient.mockResolvedValue(
      fakeClient({
        user: USER,
        tables: {
          campus_hubs: { data: { id: "gate-2" }, error: null },
          carts: {
            data: {
              restaurant_id: "midnight-biryani",
              version: 3,
              cart_items: [{ item_id: "spicy-paneer-rice-bowl", quantity: 2 }],
            },
            error: null,
          },
          menu_items: {
            data: [{ id: "spicy-paneer-rice-bowl", price_paise: 12900, packaging_paise: 500, tax_paise: 600 }],
            error: null,
          },
        },
      }),
    );
    const { body } = await read(await getCart(request("/api/cart?hubId=gate-2")));
    expect(body).toMatchObject({
      restaurantId: "midnight-biryani",
      version: 3,
      lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 2 }],
      quote: { participants: 1, subtotalPaise: 25800, deliveryFeePaise: 4000, totalPaise: 32000 },
    });
  });

  it("maps a missing campus and hub pair on preference save to unknown_hub", async () => {
    createClient.mockResolvedValue(
      fakeClient({
        user: USER,
        tables: { user_preferences: { data: null, error: { code: "23503", message: "fk" } } },
      }),
    );
    const response = await read(
      await putPreferences(
        request("/api/preferences", { method: "PUT", body: { ...prefsBody, hubId: "gate-9" } }),
      ),
    );
    expect(response).toMatchObject({ status: 404, body: { error: { code: "unknown_hub" } } });
  });

  it("signs out locally", async () => {
    const client = fakeClient({ user: USER });
    createClient.mockResolvedValue(client);
    const response = await read(await deleteSession(request("/api/session", { method: "DELETE" })));
    expect(response.body).toEqual({ mode: "account", signedIn: false, preferences: null, userId: null, role: null, roles: [], scope: null, displayName: null });
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
