import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Evidence groups:
 * - "demo pools" runs the labeled browser simulation end to end (no network for pools).
 * - "account pools, mocked" stubs Worker B's pool endpoints with route mocks, because
 *   account mode needs local Supabase, which this environment doesn't run.
 */

const MINUTE = 60_000;

type SeedPool = {
  id: string;
  restaurantId: string;
  capacity: number;
  /** Minutes until the deadline, relative to page load. */
  closesInMinutes: number;
  others: number;
  joined?: boolean;
  hubId?: string;
};

type Seed = {
  hubId?: "gate-2" | "hostel-b";
  dietary?: string | null;
  budgetPaise?: number | null;
  cart?: { restaurantId: string; lines: { itemId: string; quantity: number }[] } | null;
  pools?: SeedPool[];
  events?: { restaurantId: string; participants: number; minutesAgo: number }[];
};

/** Seeds preferences, the demo cart and the demo pool store once per tab. */
async function seed(page: Page, options: Seed = {}) {
  await page.addInitScript((o) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const hubId = o.hubId ?? "gate-2";
    const now = Date.now();
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({
        version: 1,
        campusId: "quad-demo-campus",
        hubId,
        dietary: o.dietary ?? null,
        budgetPaise: o.budgetPaise ?? null,
      }),
    );
    if (o.cart) {
      localStorage.setItem(`quad:demo-cart:${hubId}`, JSON.stringify({ v: 1, version: 1, ...o.cart }));
    }
    localStorage.setItem(
      "quad:demo-pools",
      JSON.stringify({
        v: 1,
        pools: (o.pools ?? []).map((p) => ({
          id: p.id,
          restaurantId: p.restaurantId,
          hubId: p.hubId ?? "gate-2",
          capacity: p.capacity,
          closesAt: now + p.closesInMinutes * 60_000,
          others: p.others,
          joined: p.joined ?? false,
          cancelled: false,
          version: 1,
        })),
        requests: {},
        events: (o.events ?? []).map((e, i) => ({
          id: `event-${i}`,
          restaurantId: e.restaurantId,
          hubId: "gate-2",
          participants: e.participants,
          occurredAt: new Date(now - e.minutesAgo * 60_000).toISOString(),
        })),
        // Suppress the automatic sample pools so each test controls its data.
        seededAt: { "gate-2": now, "hostel-b": now },
      }),
    );
  }, options);
}

const BIRYANI_POOL: SeedPool = {
  id: "demo-biryani",
  restaurantId: "midnight-biryani",
  capacity: 4,
  closesInMinutes: 12,
  others: 1,
};

function main(page: Page) {
  return page.getByRole("main");
}

function summary(page: Page) {
  return main(page).getByRole("region", { name: "Pool summary" });
}

async function storedPools(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("quad:demo-pools") ?? "{}").pools as unknown[]);
}

test.describe("demo pools", () => {
  test("acceptance: two students share ₹20 delivery, then ₹40 for the one who stays", async ({ page }) => {
    await seed(page, { pools: [BIRYANI_POOL] });
    await page.goto("/pools");
    await expect(main(page).getByRole("heading", { level: 1, name: /Pools/ })).toBeVisible();
    await expect(main(page).getByText("Demo simulation")).toBeVisible();
    const card = main(page).getByRole("group", { name: /Midnight Biryani/ });
    await expect(card).toContainText("1 joined");
    await expect(card).toContainText("₹40 delivery each now");
    await expect(card).toContainText("Join as the second student for est. ₹20 delivery");
    await card.getByRole("link", { name: "Midnight Biryani" }).click();

    await expect(page).toHaveURL(/\/pools\/demo-biryani$/);
    const join = main(page).getByRole("button", { name: "Join pool" });
    await join.click();
    await expect(summary(page)).toContainText("2 joined");
    await expect(summary(page)).toContainText("₹20");
    await expect(summary(page)).toContainText("You save ₹20 on delivery versus ordering solo");
    await expect(main(page).getByRole("status").filter({ hasText: "You joined. 2 students, ₹20 delivery each" })).toHaveCount(1);
    // Same control, so focus stays on it after the label changes.
    const leave = main(page).getByRole("button", { name: "Leave pool" });
    await expect(leave).toBeFocused();

    await page.reload();
    await expect(main(page).getByRole("button", { name: "Leave pool" })).toBeVisible();
    await expect(summary(page)).toContainText("2 joined");

    await main(page).getByRole("button", { name: "Leave pool" }).click();
    await expect(summary(page)).toContainText("1 joined");
    await expect(summary(page)).toContainText("₹40");
    await expect(main(page).getByRole("status").filter({ hasText: "You left the pool. Your cart is kept." })).toHaveCount(1);
    await expect(main(page).getByRole("button", { name: "Join pool" })).toBeEnabled();
  });

  test("creating a pool joins the creator once, even with a double tap", async ({ page }) => {
    await seed(page);
    await page.goto("/pools");
    await expect(main(page).getByRole("heading", { name: "No active pools at this hub." })).toBeVisible();
    await main(page).getByRole("link", { name: "Start a pool" }).first().click();
    await expect(main(page).getByRole("heading", { level: 1, name: /Start a pool/ })).toBeVisible();

    await main(page).getByRole("button", { name: "Start pool and join" }).click();
    await expect(main(page).getByText("Choose a restaurant for this pool.")).toBeVisible();

    await main(page).getByRole("radio", { name: /^Night Owl Rolls/ }).check();
    await main(page).getByRole("radio", { name: "3", exact: true }).check();
    await main(page).getByRole("radio", { name: "5 min", exact: true }).check();
    await expect(main(page).getByRole("complementary")).toContainText("3 students₹10 each");
    await main(page).getByRole("button", { name: "Start pool and join" }).dblclick();

    await expect(page).toHaveURL(/\/pools\/demo-/);
    await expect(summary(page)).toContainText("1 joined");
    await expect(summary(page)).toContainText("Up to 3 students");
    await expect(main(page).getByText(/Closes in 0[45]:/)).toBeVisible();
    expect(await storedPools(page)).toHaveLength(1);

    // One open pool per hub: creating another is redirected to the existing one.
    await page.goto("/pools/create");
    await expect(main(page).getByRole("heading", { name: "You're already in a pool at Gate 2" })).toBeVisible();
  });

  test("Pool Match ranks by cart, diet and budget and explains why", async ({ page }) => {
    await seed(page, {
      dietary: "vegetarian",
      budgetPaise: 20000,
      cart: { restaurantId: "midnight-biryani", lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] },
      pools: [BIRYANI_POOL, { id: "demo-rolls", restaurantId: "night-owl-rolls", capacity: 6, closesInMinutes: 9, others: 2 }],
    });
    await page.goto("/pools");
    const matches = main(page).getByRole("region", { name: "Pool Match" });
    const match = matches.getByRole("group", { name: /Midnight Biryani/ });
    const reasons = match.getByRole("list", { name: "Why this matches" });
    await expect(reasons).toContainText("Same restaurant as your cart");
    await expect(reasons).toContainText("Your cart est. ₹160, within your ₹200 budget");
    await expect(reasons).toContainText("₹20 less delivery than ordering solo");
    const other = main(page).getByRole("region", { name: "Other pools at Gate 2" }).getByRole("group", { name: /Night Owl Rolls/ });
    await expect(other.getByRole("list", { name: "Why this doesn't fit" })).toContainText(
      "Your cart has items from Midnight Biryani",
    );
    // No projection when joining isn't possible.
    await expect(other).not.toContainText("Join as the");

    await main(page).getByRole("button", { name: "Fits my cart" }).click();
    await expect(main(page).getByRole("region", { name: "Other pools at Gate 2" })).toHaveCount(0);
  });

  test("an incompatible cart blocks joining, and a pool blocks other restaurants", async ({ page }) => {
    await seed(page, {
      cart: { restaurantId: "campus-dosa-co", lines: [{ itemId: "masala-dosa", quantity: 1 }] },
      pools: [BIRYANI_POOL],
    });
    await page.goto("/pools/demo-biryani");
    await expect(main(page).getByRole("button", { name: "Join pool" })).toBeDisabled();
    await expect(main(page)).toContainText("Your cart has items from another restaurant.");
    await expect(main(page).getByRole("region", { name: "Your cart" })).toContainText(
      "Your cart has items from Campus Dosa Co., so it can't go in this pool.",
    );

    // Empty the cart, join, then try to add food from elsewhere.
    await page.goto("/cart");
    await main(page).getByRole("button", { name: "Remove Masala Dosa" }).click();
    await page.goto("/pools/demo-biryani");
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(main(page).getByRole("button", { name: "Leave pool" })).toBeVisible();

    await page.goto("/restaurant/campus-dosa-co");
    await expect(main(page).getByRole("region", { name: "Pools for Campus Dosa Co." })).toContainText(
      "You're in a pool for another restaurant",
    );
    await main(page).getByRole("button", { name: "Add Masala Dosa" }).click();
    await expect(main(page).getByRole("alert")).toContainText("You're in a Midnight Biryani pool. Leave it before ordering");
    await expect(main(page).getByRole("button", { name: "Add Masala Dosa" })).toBeVisible();
  });

  test("a full pool explains why joining is off and hides the projection", async ({ page }) => {
    await seed(page, { pools: [{ ...BIRYANI_POOL, capacity: 2, others: 2 }] });
    await page.goto("/pools/demo-biryani");
    await expect(summary(page)).toContainText("2 joined");
    await expect(main(page).getByRole("button", { name: "Join pool" })).toBeDisabled();
    await expect(main(page).getByRole("button", { name: "Join pool" })).toHaveAccessibleDescription("This pool is full.");
    await expect(summary(page)).not.toContainText("Join as the");
  });

  test("at the deadline a solo pool expires and a pool of two locks", async ({ page }) => {
    await page.clock.install();
    await seed(page, {
      pools: [
        { id: "demo-solo", restaurantId: "midnight-biryani", capacity: 4, closesInMinutes: 1, others: 0, joined: true },
        { id: "demo-pair", restaurantId: "night-owl-rolls", capacity: 4, closesInMinutes: 1, others: 2 },
      ],
    });
    await page.goto("/pools/demo-solo");
    await expect(main(page).getByText(/Closes in 0[01]:/)).toBeVisible();
    await page.clock.fastForward("01:05");
    await expect(main(page)).toContainText("This pool closed before a second student joined. Your cart is kept.");
    await expect(main(page).getByRole("button", { name: /Join pool|Leave pool/ })).toHaveCount(0);
    await expect(main(page).getByRole("link", { name: "Start a new pool" })).toBeVisible();

    await page.goto("/pools/demo-pair");
    await expect(main(page)).toContainText("Joining closed with 2 students. Membership is locked.");
    await expect(main(page).getByRole("button", { name: "Join pool" })).toHaveCount(0);
  });

  test("a stale version refreshes the room and explains the change", async ({ page }) => {
    await seed(page, { pools: [BIRYANI_POOL] });
    await page.goto("/pools/demo-biryani");
    await expect(summary(page)).toContainText("1 joined");
    // Another student joins between our read and our tap (no event reaches this tab).
    await page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem("quad:demo-pools")!);
      store.pools[0].others = 2;
      store.pools[0].version = 2;
      localStorage.setItem("quad:demo-pools", JSON.stringify(store));
    });
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(main(page).getByRole("status").filter({ hasText: "This pool changed while you were looking" })).toBeVisible();
    await expect(summary(page)).toContainText("2 joined");
    await expect(main(page).getByRole("button", { name: "Join pool" })).toBeEnabled();
  });

  test("a departure by someone else is explained", async ({ page }) => {
    await seed(page, { pools: [{ ...BIRYANI_POOL, others: 2 }] });
    await page.goto("/pools/demo-biryani");
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(summary(page)).toContainText("₹10");
    await page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem("quad:demo-pools")!);
      store.pools[0].others = 1;
      store.pools[0].version += 1;
      localStorage.setItem("quad:demo-pools", JSON.stringify(store));
      window.dispatchEvent(new Event("quad:demo-pools-change"));
    });
    await expect(summary(page)).toContainText("A student left, so delivery is now ₹20 each.");
  });

  test("pools and membership stay with their hub", async ({ page }) => {
    await seed(page, { pools: [BIRYANI_POOL] });
    await page.goto("/pools/demo-biryani");
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(main(page).getByRole("button", { name: "Leave pool" })).toBeVisible();

    await page.goto("/pools");
    await page.getByRole("button", { name: /change pickup hub/i }).click();
    await page.getByRole("dialog", { name: "Change pickup hub" }).getByRole("button", { name: /^Hostel B Lobby/ }).click();
    await expect(main(page).getByRole("heading", { name: "No active pools at this hub." })).toBeVisible();
    await expect(main(page).getByRole("region", { name: "Your pool" })).toHaveCount(0);

    // A Gate 2 room opened while at Hostel B can't be joined from here.
    await page.goto("/pools/demo-biryani");
    await expect(main(page)).toContainText("Pickup at Gate 2");

    await page.goto("/pools");
    await page.getByRole("button", { name: /change pickup hub/i }).click();
    await page.getByRole("dialog", { name: "Change pickup hub" }).getByRole("button", { name: /^Gate 2/ }).click();
    await expect(main(page).getByRole("region", { name: "Your pool" })).toContainText("You're in this pool");
  });

  test("home, restaurant and cart lead to pools", async ({ page }) => {
    await seed(page, {
      cart: { restaurantId: "midnight-biryani", lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] },
      pools: [BIRYANI_POOL],
    });
    await page.goto("/");
    const homePools = main(page).getByRole("region", { name: /Pools at Gate 2/ });
    await expect(homePools.getByRole("group", { name: /Midnight Biryani/ })).toBeVisible();
    // The Round 1 simulated preview stays separate from real membership.
    await expect(page.getByRole("article", { name: "Demo · Midnight Biryani" })).toContainText("3 joined");

    await page.goto("/restaurant/midnight-biryani");
    const strip = main(page).getByRole("region", { name: "Pools for Midnight Biryani" });
    await expect(strip).toContainText("1 joined");
    await expect(strip).toContainText("₹20 if you join");

    await page.goto("/cart");
    const offer = main(page).getByRole("region", { name: "Pool this order" });
    await expect(offer).toContainText("Join the open Midnight Biryani pool and this cart is est. ₹160 instead of ₹180 solo.");
    // The solo quote is unchanged.
    await expect(main(page).getByRole("region", { name: /Price estimate/ })).toContainText(/Estimated total\s*₹180/);
    await offer.getByRole("link", { name: "View pool" }).click();
    await expect(page).toHaveURL(/\/pools\/demo-biryani$/);
    await expect(main(page).getByRole("region", { name: "Your cart" })).toContainText("Est. if you join₹160");
  });

  test("Campus Pulse shows aggregates only and hides small groups", async ({ page }) => {
    await seed(page, {
      pools: [{ id: "demo-rolls", restaurantId: "night-owl-rolls", capacity: 6, closesInMinutes: 9, others: 3 }],
      events: [
        { restaurantId: "night-owl-rolls", participants: 3, minutesAgo: 4 },
        { restaurantId: "green-tiffin", participants: 2, minutesAgo: 1 },
      ],
    });
    await page.goto("/pulse");
    const feed = main(page).getByRole("list");
    await expect(feed.getByRole("listitem")).toHaveCount(1);
    await expect(feed).toContainText("3 students pooled from Night Owl Rolls");
    await expect(feed).toContainText("Gate 2 · your hub · 4 min ago");
    await expect(main(page)).not.toContainText("Green Tiffin");
    await feed.getByRole("link", { name: "View pool" }).click();
    await expect(page).toHaveURL(/\/pools\/demo-rolls$/);
  });

  test("pool pages have no horizontal overflow", async ({ page }) => {
    await seed(page, { pools: [BIRYANI_POOL] });
    for (const path of ["/pools", "/pools/create", "/pools/demo-biryani", "/pulse"]) {
      await page.goto(path);
      await expect(main(page).getByRole("heading", { level: 1 }).first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(0);
    }
  });
});

// ---------------------------------------------------------------------------

const POOL_ID = "6f1c1a52-6b2c-4c5f-9b77-1d2f3c4b5a60";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ServerPool = { participants: number; joined: boolean; version: number; status?: string; capacity?: number };

function poolJson(s: ServerPool) {
  const fee = [4000, 2000, 1000, 0];
  const capacity = s.capacity ?? 4;
  return {
    id: POOL_ID,
    restaurantId: "midnight-biryani",
    hubId: "gate-2",
    status: s.status ?? "OPEN",
    closesAt: new Date(Date.now() + 10 * MINUTE).toISOString(),
    capacity,
    participants: s.participants,
    joined: s.joined,
    version: s.version,
    deliveryFeePaise: s.participants > 0 ? fee[Math.min(s.participants, 4) - 1] : null,
    projectedFeePaise: !s.joined && s.participants < capacity ? fee[Math.min(s.participants + 1, 4) - 1] : null,
  };
}

/** Signed-in account with an empty server cart and one pool served by mocks. */
async function mockAccount(
  page: Page,
  server: ServerPool,
  handlers: { change?: (route: Route, body: { version: number; requestId: string }, action: string) => Promise<boolean> } = {},
) {
  const preferences = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { mode: "account", signedIn: true, preferences } }),
  );
  await page.route("**/api/cart*", (route) =>
    route.fulfill({ json: { hubId: "gate-2", restaurantId: null, lines: [], version: 0, quote: null } }),
  );
  await page.route("**/api/pulse*", (route) => route.fulfill({ json: { events: [] } }));
  await page.route("**/api/pools?*", (route) =>
    route.fulfill({ json: { pools: [poolJson(server)], serverTime: new Date().toISOString() } }),
  );
  await page.route(`**/api/pools/${POOL_ID}`, (route) =>
    route.fulfill({ json: { pool: poolJson(server), serverTime: new Date().toISOString() } }),
  );
  await page.route(`**/api/pools/${POOL_ID}/*`, async (route) => {
    const action = route.request().url().endsWith("/join") ? "join" : "leave";
    const body = route.request().postDataJSON() as { version: number; requestId: string };
    if (handlers.change && (await handlers.change(route, body, action))) return;
    if (body.version !== server.version) {
      return route.fulfill({ status: 409, json: { error: { code: "stale_version", message: "Stale" } } });
    }
    server.joined = action === "join";
    server.participants += action === "join" ? 1 : -1;
    server.version += 1;
    return route.fulfill({ json: { pool: poolJson(server), serverTime: new Date().toISOString() } });
  });
}

test.describe("account pools, mocked", () => {
  test("join and leave use versioned requests and server fees", async ({ page }) => {
    const bodies: { version: number; requestId: string }[] = [];
    const server = { participants: 1, joined: false, version: 7 };
    await mockAccount(page, server, {
      change: async (_route, body) => {
        bodies.push(body);
        return false;
      },
    });
    await page.goto(`/pools/${POOL_ID}`);
    await expect(main(page).getByText("Demo simulation")).toHaveCount(0);
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(summary(page)).toContainText("2 joined");
    await expect(summary(page)).toContainText("₹20");
    await main(page).getByRole("button", { name: "Leave pool" }).click();
    await expect(summary(page)).toContainText("1 joined");

    expect(bodies.map((b) => b.version)).toEqual([7, 8]);
    expect(bodies.every((b) => UUID.test(b.requestId))).toBe(true);
    expect(bodies[0].requestId).not.toBe(bodies[1].requestId);
    // Only aggregate data reaches the page.
    await expect(summary(page).getByRole("list", { name: "1 of 4 spots filled" })).toBeVisible();
  });

  test("a lost response is retried with the same request ID", async ({ page }) => {
    const ids: string[] = [];
    const server = { participants: 1, joined: false, version: 3 };
    let dropFirst = true;
    await mockAccount(page, server, {
      change: async (route, body) => {
        ids.push(body.requestId);
        if (dropFirst) {
          dropFirst = false;
          await route.abort("connectionreset");
          return true;
        }
        return false;
      },
    });
    await page.goto(`/pools/${POOL_ID}`);
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Couldn't reach Quad, so we can't confirm you joined");
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(summary(page)).toContainText("2 joined");
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  test("double taps send one join", async ({ page }) => {
    let calls = 0;
    const server = { participants: 1, joined: false, version: 1 };
    await mockAccount(page, server, {
      change: async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 300));
        return false;
      },
    });
    await page.goto(`/pools/${POOL_ID}`);
    await main(page).getByRole("button", { name: "Join pool" }).dblclick();
    await expect(summary(page)).toContainText("2 joined");
    expect(calls).toBe(1);
  });

  test("a full pool conflict refreshes and explains", async ({ page }) => {
    const server: ServerPool = { participants: 3, joined: false, version: 1 };
    await mockAccount(page, server, {
      change: async (route) => {
        server.participants = 4;
        server.version = 2;
        await route.fulfill({ status: 409, json: { error: { code: "pool_full", message: "This pool is full." } } });
        return true;
      },
    });
    await page.goto(`/pools/${POOL_ID}`);
    await main(page).getByRole("button", { name: "Join pool" }).click();
    await expect(main(page).getByRole("status").filter({ hasText: "This pool just filled up." })).toBeVisible();
    await expect(summary(page)).toContainText("4 joined");
    await expect(main(page).getByRole("button", { name: "Join pool" })).toBeDisabled();
  });

  test("lost connection keeps last-known values and recovers", async ({ page }) => {
    const server = { participants: 2, joined: true, version: 4 };
    await mockAccount(page, server);
    await page.goto(`/pools/${POOL_ID}`);
    await expect(summary(page)).toContainText("2 joined");

    await page.route(`**/api/pools/${POOL_ID}`, (route) => route.abort("internetdisconnected"));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(main(page).getByRole("status").filter({ hasText: "Reconnecting. Showing the last values" })).toBeVisible();
    await expect(summary(page)).toContainText("2 joined");

    await page.unroute(`**/api/pools/${POOL_ID}`);
    server.participants = 3;
    await page.route(`**/api/pools/${POOL_ID}`, (route) =>
      route.fulfill({ json: { pool: poolJson(server), serverTime: new Date().toISOString() } }),
    );
    await main(page).getByRole("button", { name: "Try now" }).click();
    await expect(main(page).getByText("Reconnecting.")).toHaveCount(0);
    await expect(summary(page)).toContainText("3 joined");
  });

  test("unavailable pool service leaves ordering usable", async ({ page }) => {
    await mockAccount(page, { participants: 1, joined: false, version: 1 });
    await page.route("**/api/pools?*", (route) =>
      route.fulfill({ status: 503, json: { error: { code: "accounts_unavailable", message: "x" } } }),
    );
    await page.goto("/pools");
    await expect(main(page).getByRole("alert")).toContainText("Pools aren't available right now.");
    await expect(main(page).getByRole("link", { name: "Explore food" })).toBeVisible();
  });
});
