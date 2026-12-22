import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence groups:
 * - "demo checkout" runs the labeled browser simulation, which uses Worker B's
 *   real AutoSplit module, from a locked pool through pickup.
 * - "account checkout, mocked" stubs Worker B's endpoints with route mocks,
 *   because account mode needs local Supabase, which this environment doesn't run.
 */

const MINUTE = 60_000;

/** A Midnight Biryani pool that locked a minute ago with the viewer and two simulated students. */
async function seedLockedPool(page: Page, options: { lines?: { itemId: string; quantity: number }[] } = {}) {
  await page.addInitScript((o) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const now = Date.now();
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null }),
    );
    localStorage.setItem(
      "quad:demo-cart:gate-2",
      JSON.stringify({
        v: 1,
        version: 1,
        restaurantId: "midnight-biryani",
        lines: o.lines ?? [{ itemId: "spicy-paneer-rice-bowl", quantity: 2 }],
      }),
    );
    localStorage.setItem(
      "quad:demo-pools",
      JSON.stringify({
        v: 1,
        pools: [
          {
            id: "demo-locked",
            restaurantId: "midnight-biryani",
            hubId: "gate-2",
            capacity: 4,
            closesAt: now - 60_000,
            others: 2,
            joined: true,
            cancelled: false,
            version: 3,
          },
        ],
        requests: {},
        events: [],
        seededAt: { "gate-2": now, "hostel-b": now },
      }),
    );
  }, options);
}

function main(page: Page) {
  return page.getByRole("main");
}

function share(page: Page) {
  return main(page).getByRole("complementary", { name: "Your share" });
}

async function placeOrder(page: Page) {
  await page.goto("/checkout?pool=demo-locked");
  await share(page).getByRole("button", { name: /^Confirm ₹/ }).click();
  await share(page).getByRole("button", { name: /^Pay ₹/ }).click();
  await share(page).getByRole("link", { name: "Track your order" }).click();
  await expect(page).toHaveURL(/\/orders\/demo-order-/);
}

test.describe("demo checkout", () => {
  test("a locked pool leads to an itemized share with transparent rows", async ({ page }) => {
    await seedLockedPool(page);
    await page.goto("/");
    await main(page).getByRole("link", { name: /Your pool locked/ }).click();
    await expect(page).toHaveURL(/\/checkout\?pool=demo-locked$/);

    await expect(main(page).getByRole("heading", { level: 1, name: /Checkout/ })).toBeVisible();
    await expect(main(page).getByText("Simulated payment").first()).toBeVisible();
    await expect(main(page).getByRole("listitem").filter({ hasText: "Confirm your share" })).toHaveAttribute("aria-current", "step");

    const rows = share(page).locator("dl > div");
    await expect(share(page)).toContainText("₹271.70");
    await expect(rows.filter({ hasText: "Your items" })).toContainText("₹258");
    await expect(rows.filter({ hasText: "Discount" })).toContainText("−₹18.30");
    await expect(rows.filter({ hasText: "Packaging" })).toContainText("₹10");
    await expect(rows.filter({ hasText: "Tax" })).toContainText("₹12");
    await expect(rows.filter({ hasText: "Delivery" })).toContainText("₹10");
    await expect(rows.filter({ hasText: "Your total" })).toContainText("₹271.70");
    await expect(share(page)).toContainText("Order total ₹743 for 3 students");
    await expect(share(page)).toContainText("from rounding");
    // Only counts about other students.
    await expect(main(page).getByRole("region", { name: "Everyone's progress" })).toContainText("Confirmed2 / 3");
  });

  test("confirm, then pay once with a double tap, creates one order and a private code", async ({ page }) => {
    await seedLockedPool(page);
    await page.goto("/checkout?pool=demo-locked");
    await share(page).getByRole("button", { name: "Confirm ₹271.70" }).click();
    await expect(main(page).getByRole("listitem").filter({ hasText: "Simulated payment" })).toHaveAttribute("aria-current", "step");
    await expect(share(page)).toContainText("No card or UPI details are asked for");
    await share(page).getByRole("button", { name: "Pay ₹271.70" }).dblclick();
    await expect(share(page).getByRole("status")).toContainText("Order placed");

    const orders = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("quad:demo-orders")!).orders));
    expect(orders).toHaveLength(1);

    await share(page).getByRole("link", { name: "Track your order" }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Order placed" })).toBeVisible();
    const pickup = main(page).getByRole("region", { name: "Pick up at" });
    await expect(pickup).toContainText("Gate 2");
    await expect(pickup).toContainText(/Q-\d\d/);
    await expect(pickup).toContainText("••••");
    await pickup.getByRole("button", { name: "Show code" }).click();
    await expect(pickup.getByRole("button", { name: "Hide code" })).toHaveAttribute("aria-pressed", "true");
    await expect(pickup).toContainText(/\d{4}/);

    // The ordered cart is cleared so it can't be placed twice.
    await page.goto("/cart");
    await expect(main(page).getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  });

  test("changing the split or shared portions re-quotes and asks again", async ({ page }) => {
    await seedLockedPool(page);
    await page.goto("/checkout?pool=demo-locked");
    await share(page).getByRole("button", { name: "Confirm ₹271.70" }).click();
    await expect(share(page).getByRole("button", { name: /^Pay/ })).toBeVisible();

    await main(page).getByRole("radio", { name: /^Equal/ }).check();
    await expect(main(page).getByRole("status").filter({ hasText: /^Your share changed from/ })).toContainText(
      /from ₹271\.70 to ₹247\.6[67]/,
    );
    await expect(share(page)).toContainText("Equal split: the ₹743 order divided by 3");
    await expect(share(page).getByRole("button", { name: /^Confirm ₹247\.6[67]$/ })).toBeVisible();

    await main(page).getByRole("radio", { name: /^Itemized/ }).check();
    await main(page).getByRole("button", { name: "One more portion of Chicken Dum Biryani" }).click();
    await expect(main(page).getByRole("group", { name: "Chicken Dum Biryani portions" })).toContainText("1");
    await expect(share(page).getByRole("list", { name: "Your dishes" })).toContainText("Chicken Dum Biryani · shared, 1 of 3 portions");
    await expect(share(page).locator("dl > div").filter({ hasText: "Shared portions" })).toBeVisible();
  });

  test("withdrawing needs explicit confirmation and keeps the cart", async ({ page }) => {
    await seedLockedPool(page);
    await page.goto("/checkout?pool=demo-locked");
    const trigger = main(page).getByRole("button", { name: "Withdraw from this order" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Withdraw from this order?" });
    await expect(dialog).toContainText("The other 2 students' amounts will be re-quoted");
    await expect(dialog.getByRole("button", { name: "Stay in order" })).toBeFocused();
    await dialog.getByRole("button", { name: "Stay in order" }).click();
    await expect(trigger).toBeFocused();

    await trigger.click();
    await dialog.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(share(page)).toContainText("You withdrew from this order. Nothing was charged and your cart is kept.");
    await page.goto("/cart");
    await expect(main(page)).toContainText("Spicy Paneer Rice Bowl");
  });

  test("the confirmation window closes and cancels the checkout", async ({ page }) => {
    await page.clock.install();
    await seedLockedPool(page);
    await page.goto("/checkout?pool=demo-locked");
    await expect(main(page)).toContainText(/Confirm and pay within 1[34]:/);
    await page.clock.fastForward("15:00");
    await expect(share(page)).toContainText("This checkout was cancelled before everyone paid. Nothing was charged");
    await expect(share(page).getByRole("button", { name: /^Confirm/ })).toHaveCount(0);
  });

  test("tracking, pickup help and the code handoff", async ({ page }) => {
    await page.clock.install();
    await seedLockedPool(page);
    await placeOrder(page);
    const code = await page.evaluate(
      () => Object.values(JSON.parse(localStorage.getItem("quad:demo-orders")!).orders as Record<string, { pickupCode: string }>)[0].pickupCode,
    );

    const help = main(page).getByRole("region", { name: "Pickup help" });
    await help.getByRole("radio", { name: /^Step-free handover/ }).check();
    await help.getByRole("button", { name: "Save pickup option" }).click();
    await expect(help).toContainText("Saved.");

    await help.getByRole("radio", { name: /^Another hub/ }).check();
    await help.getByLabel("Deliver to").selectOption("hostel-b");
    await help.getByRole("button", { name: "Save pickup option" }).click();
    await expect(main(page).getByRole("region", { name: "Pick up at" })).toContainText("Hostel B Lobby");

    const tracking = main(page).getByRole("region", { name: /Delivery to/ });
    await expect(tracking).toContainText("1 trip · 3 bags, each tagged for its student");

    await page.clock.fastForward("03:05");
    await expect(main(page).getByRole("heading", { level: 1, name: "On the way to the hub" })).toBeVisible();
    await expect(help).toContainText("pickup options are locked");

    await page.clock.fastForward("03:05");
    await expect(main(page).getByRole("heading", { level: 1, name: "Ready at the hub" })).toBeVisible();
    const handoff = main(page).getByRole("region", { name: /Hub handoff/ });
    const wrong = code === "0000" ? "1111" : "0000";
    await handoff.getByLabel("Pickup code").fill(wrong);
    await handoff.getByRole("button", { name: "Release bag" }).click();
    await expect(main(page).getByRole("alert")).toContainText("That code doesn't match. 4 tries left.");
    await handoff.getByLabel("Pickup code").fill(code);
    await handoff.getByRole("button", { name: "Release bag" }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Collected" })).toBeVisible();
    await expect(tracking.getByRole("listitem").filter({ hasText: "Collected by you" })).toContainText(/\d/);
  });

  test("order history shows an empty state, then the order", async ({ page }) => {
    await seedLockedPool(page);
    await page.goto("/orders");
    await expect(main(page).getByRole("heading", { name: "Your orders will appear here after checkout." })).toBeVisible();
    await placeOrder(page);
    await page.goto("/orders");
    const row = main(page).getByRole("link", { name: /Midnight Biryani/ });
    await expect(row).toContainText("₹271.70");
    await expect(row).toContainText("Order placed");
  });

  test("checkout and order pages have no horizontal overflow", async ({ page }) => {
    await seedLockedPool(page);
    await placeOrder(page);
    const orderUrl = new URL(page.url()).pathname;
    for (const path of ["/checkout?pool=demo-locked", "/orders", orderUrl]) {
      await page.goto(path);
      await expect(main(page).getByRole("heading", { level: 1 }).first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(0);
    }
  });
});

// ---------------------------------------------------------------------------

const POOL_ID = "6f1c1a52-6b2c-4c5f-9b77-1d2f3c4b5a60";
const ORDER_ID = "0d6c3b1e-7f0a-4a49-8f53-2a1c9e0b7d11";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mockShare(totalPaise: number) {
  return {
    lines: [{ itemId: "spicy-paneer-rice-bowl", name: "Spicy Paneer Rice Bowl", quantity: 1, kind: "OWN", portions: null, totalPortions: null, amountPaise: 12900 }],
    itemsPaise: 12900,
    sharedPaise: 0,
    discountPaise: 0,
    packagingPaise: 500,
    taxPaise: 600,
    deliveryPaise: totalPaise - 14000,
    roundingPaise: 0,
    totalPaise,
  };
}

type ServerCheckout = { status: string; myState: string; quoteVersion: number; total: number; previous?: number; orderId?: string };

function checkoutJson(s: ServerCheckout) {
  return {
    checkout: {
      poolId: POOL_ID,
      restaurantId: "midnight-biryani",
      hubId: "gate-2",
      status: s.status,
      version: s.quoteVersion + 10,
      quoteVersion: s.quoteVersion,
      splitMode: "ITEMIZED",
      equalAgreed: 0,
      myEqualVote: false,
      participants: 2,
      confirmed: s.myState === "PENDING" ? 1 : 2,
      paid: s.myState === "PAID" ? 2 : 0,
      orderTotalPaise: s.total * 2,
      discount: null,
      sharedDishes: [],
      myShare: mockShare(s.total),
      myState: s.myState,
      previousShare: s.previous ? { quoteVersion: s.quoteVersion - 1, totalPaise: s.previous } : null,
      changeReason: s.previous ? "An item became unavailable." : null,
      confirmDeadline: new Date(Date.now() + 10 * MINUTE).toISOString(),
      orderId: s.orderId ?? null,
    },
    serverTime: new Date().toISOString(),
  };
}

async function mockAccount(page: Page) {
  const preferences = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };
  await page.route("**/api/session", (route) => route.fulfill({ json: { mode: "account", signedIn: true, preferences } }));
  await page.route("**/api/cart*", (route) =>
    route.fulfill({ json: { hubId: "gate-2", restaurantId: null, lines: [], version: 0, quote: null } }),
  );
  await page.route("**/api/pools?*", (route) => route.fulfill({ json: { pools: [], serverTime: new Date().toISOString() } }));
  await page.route("**/api/orders", (route) => route.fulfill({ json: { orders: [], serverTime: new Date().toISOString() } }));
}

test.describe("account checkout, mocked", () => {
  test("confirm and pay send the quote version and reuse the request ID after a lost response", async ({ page }) => {
    await mockAccount(page);
    const server: ServerCheckout = { status: "AWAITING_CONFIRMATION", myState: "PENDING", quoteVersion: 4, total: 16000 };
    const confirmBodies: { quoteVersion: number; requestId: string }[] = [];
    let dropped = false;
    await page.route(`**/api/pools/${POOL_ID}/checkout`, (route) => route.fulfill({ json: checkoutJson(server) }));
    await page.route(`**/api/pools/${POOL_ID}/checkout/confirm`, async (route) => {
      confirmBodies.push(route.request().postDataJSON());
      if (!dropped) {
        dropped = true;
        return route.abort("connectionreset");
      }
      Object.assign(server, { status: "AWAITING_PAYMENT", myState: "CONFIRMED" });
      return route.fulfill({ json: checkoutJson(server) });
    });
    await page.route(`**/api/pools/${POOL_ID}/checkout/pay`, async (route) => {
      expect(route.request().postDataJSON().quoteVersion).toBe(4);
      Object.assign(server, { status: "CONFIRMED", myState: "PAID", orderId: ORDER_ID });
      return route.fulfill({ json: checkoutJson(server) });
    });

    await page.goto(`/checkout?pool=${POOL_ID}`);
    await share(page).getByRole("button", { name: "Confirm ₹160" }).click();
    await expect(share(page).getByRole("alert")).toContainText("Couldn't reach Quad");
    await share(page).getByRole("button", { name: "Confirm ₹160" }).click();
    await share(page).getByRole("button", { name: "Pay ₹160" }).click();
    await expect(share(page).getByRole("link", { name: "Track your order" })).toHaveAttribute("href", `/orders/${ORDER_ID}`);

    expect(confirmBodies).toHaveLength(2);
    expect(confirmBodies[0].quoteVersion).toBe(4);
    expect(UUID.test(confirmBodies[0].requestId)).toBe(true);
    expect(confirmBodies[1].requestId).toBe(confirmBodies[0].requestId);
  });

  test("a changed quote reloads and shows the old and new amounts", async ({ page }) => {
    await mockAccount(page);
    const server: ServerCheckout = { status: "AWAITING_CONFIRMATION", myState: "PENDING", quoteVersion: 2, total: 16000 };
    await page.route(`**/api/pools/${POOL_ID}/checkout`, (route) => route.fulfill({ json: checkoutJson(server) }));
    await page.route(`**/api/pools/${POOL_ID}/checkout/confirm`, (route) => {
      Object.assign(server, { quoteVersion: 3, total: 18000, previous: 16000 });
      return route.fulfill({
        status: 409,
        json: { error: { code: "quote_changed", message: "An item became unavailable, so your share changed." } },
      });
    });
    await page.goto(`/checkout?pool=${POOL_ID}`);
    await share(page).getByRole("button", { name: "Confirm ₹160" }).click();
    await expect(share(page).getByRole("status").filter({ hasText: "An item became unavailable" })).toBeVisible();
    await expect(main(page).getByRole("status").filter({ hasText: /^Your share changed from/ })).toContainText("from ₹160 to ₹180");
    await expect(share(page).getByRole("button", { name: "Confirm ₹180" })).toBeVisible();
  });

  test("the order page shows only the viewer's bag and code", async ({ page }) => {
    await mockAccount(page);
    const placed = new Date(Date.now() - 2 * MINUTE).toISOString();
    await page.route(`**/api/orders/${ORDER_ID}`, (route) =>
      route.fulfill({
        json: {
          order: {
            id: ORDER_ID,
            poolId: POOL_ID,
            restaurantId: "midnight-biryani",
            hubId: "gate-2",
            hub: { name: "Gate 2", location: "Main gate security desk", access: "Step-free, lit and staffed through the night" },
            status: "PREPARING",
            createdAt: placed,
            updatedAt: placed,
            timeline: [
              { status: "CONFIRMED", at: placed },
              { status: "PREPARING", at: placed },
              { status: "OUT_FOR_DELIVERY", at: null },
              { status: "AT_HUB", at: null },
              { status: "COMPLETED", at: null },
            ],
            participants: 2,
            collectedBags: 0,
            quoteVersion: 4,
            splitMode: "ITEMIZED",
            myShare: mockShare(16000),
            paymentReference: "SIM-ABCD1234",
            bagTag: "Q-42",
            pickupCode: "5831",
            adjustments: [],
            refundedPaise: 0,
            collectedAt: null,
            pickupAttemptsRemaining: 5,
            pickupAssistance: "NONE",
            alternateHubId: null,
            assistanceEditable: true,
            estimatedArrival: new Date(Date.now() + 4 * MINUTE).toISOString(),
          },
          serverTime: new Date().toISOString(),
        },
      }),
    );
    await page.goto(`/orders/${ORDER_ID}`);
    await expect(main(page).getByRole("heading", { level: 1, name: "Being prepared" })).toBeVisible();
    const pickup = main(page).getByRole("region", { name: "Pick up at" });
    await expect(pickup).toContainText("Q-42");
    await expect(pickup).not.toContainText("5831");
    await pickup.getByRole("button", { name: "Show code" }).click();
    await expect(pickup).toContainText("5831");
    await expect(main(page)).toContainText("SIM-ABCD1234");
    await expect(main(page).getByRole("region", { name: /Delivery to Gate 2/ })).toContainText("1 trip · 2 bags");
  });

  test("an unavailable checkout service explains itself", async ({ page }) => {
    await mockAccount(page);
    await page.route(`**/api/pools/${POOL_ID}/checkout`, (route) =>
      route.fulfill({ status: 503, json: { error: { code: "accounts_unavailable", message: "Accounts are not available." } } }),
    );
    await page.goto(`/checkout?pool=${POOL_ID}`);
    await expect(main(page).getByRole("alert")).toContainText("Couldn't load checkout");
    await expect(main(page).getByRole("button", { name: "Try again" })).toBeVisible();
  });
});
