import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const HUB_ID = "gate-2";
const ACCOUNT_A = "student-a";
const ACCOUNT_B = "student-b";
const PREFERENCES = { campusId: "quad-demo-campus", hubId: HUB_ID, dietary: null, budgetPaise: null };
const PRIVATE_QUERY = "Private search for account A";
const PRIVATE_DRAFT = "Unsent draft for account A";

function main(page: Page) {
  return page.getByRole("main");
}

async function mockAccountSwitch(context: BrowserContext) {
  let userId = ACCOUNT_A;
  let revoked = false;
  let holdAccountAOrders = false;
  let accountAOrdersStarted = false;
  let releaseAccountAOrders!: () => void;
  const accountAOrdersGate = new Promise<void>((resolve) => {
    releaseAccountAOrders = resolve;
  });
  let accountBSessionReads = 0;

  await context.route("**/api/session", (route) => {
    if (route.request().method() === "GET" && userId === ACCOUNT_B) accountBSessionReads += 1;
    return route.fulfill({
      json: revoked
        ? { mode: "account", signedIn: false, userId: null, role: null, preferences: null }
        : { mode: "account", signedIn: true, userId, role: "student", preferences: PREFERENCES },
    });
  });
  await context.route("**/api/cart*", (route) => {
    if (revoked) return route.fulfill({ status: 401, json: { error: { code: "unauthenticated", message: "x" } } });
    return route.fulfill({
      json: {
        hubId: HUB_ID,
        restaurantId: userId === ACCOUNT_A ? "midnight-biryani" : null,
        lines: userId === ACCOUNT_A ? [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] : [],
        version: 1,
        quote:
          userId === ACCOUNT_A
            ? {
                participants: 1,
                subtotalPaise: 12900,
                packagingPaise: 500,
                taxPaise: 600,
                discountPaise: 0,
                deliveryFeePaise: 4000,
                totalPaise: 18000,
              }
            : null,
      },
    });
  });
  await context.route("**/api/orders", async (route) => {
    const requestUserId = userId;
    if (requestUserId === ACCOUNT_A && holdAccountAOrders) {
      accountAOrdersStarted = true;
      await accountAOrdersGate;
    }
    return route.fulfill({
      json: {
        orders:
          requestUserId === ACCOUNT_A
            ? [
                {
                  id: "private-order-a",
                  poolId: "pool-a",
                  restaurantId: "midnight-biryani",
                  hubId: HUB_ID,
                  status: "PREPARING",
                  createdAt: "2026-01-01T12:00:00.000Z",
                  participants: 1,
                  collectedAt: null,
                  totalPaise: 18000,
                },
              ]
            : [],
        serverTime: new Date().toISOString(),
      },
    });
  });

  return {
    switchTo(nextUserId: string) {
      userId = nextUserId;
    },
    revoke() {
      revoked = true;
    },
    holdAOrders() {
      holdAccountAOrders = true;
    },
    releaseAOrders: () => releaseAccountAOrders(),
    accountAOrdersStarted: () => accountAOrdersStarted,
    accountBReads: () => accountBSessionReads,
  };
}

async function notifySessionChanged(page: Page) {
  await page.evaluate(() => {
    const channel = new BroadcastChannel("quad-session-change");
    channel.postMessage("refresh");
    channel.close();
  });
}

test("account changes across tabs isolate carts, orders, Food Guide history and drafts", async ({ browser }) => {
  const context = await browser.newContext();
  const accounts = await mockAccountSwitch(context);
  const tabA = await context.newPage();
  const tabB = await context.newPage();

  await tabB.addInitScript(
    ({ query, draft }) => {
      localStorage.setItem("quad:guide-recent:account:student-a", JSON.stringify([query]));
      sessionStorage.setItem("quad:guide-draft:account:student-a:gate-2", draft);
    },
    { query: PRIVATE_QUERY, draft: PRIVATE_DRAFT },
  );

  try {
    await tabA.goto("/");
    await tabB.goto("/food-guide");
    const composer = tabB.getByRole("textbox", { name: "Tell Food Guide what you're craving" });
    await expect(composer).toHaveValue(PRIVATE_DRAFT);
    await expect(main(tabB).getByRole("region", { name: "Recent searches" })).toContainText(PRIVATE_QUERY);

    await tabB.goto("/cart");
    await expect(main(tabB)).toContainText("Spicy Paneer Rice Bowl");
    await tabB.goto("/orders");
    await expect(tabB.getByRole("link", { name: /Midnight Biryani/ })).toBeVisible();

    accounts.switchTo(ACCOUNT_B);
    await notifySessionChanged(tabA);
    await expect.poll(accounts.accountBReads).toBeGreaterThan(0);

    await expect(main(tabB).getByText("Your orders will appear here after checkout.")).toBeVisible();
    await tabB.goto("/cart");
    await expect(main(tabB)).not.toContainText("Spicy Paneer Rice Bowl");
    await tabB.goto("/food-guide");
    await expect(tabB.getByRole("textbox", { name: "Tell Food Guide what you're craving" })).toHaveValue("");
    await expect(main(tabB).getByRole("region", { name: "Recent searches" })).toHaveCount(0);

    accounts.switchTo(ACCOUNT_A);
    await notifySessionChanged(tabA);
    await tabB.goto("/food-guide");
    await expect(tabB.getByRole("textbox", { name: "Tell Food Guide what you're craving" })).toHaveValue(PRIVATE_DRAFT);
    await expect(main(tabB).getByRole("region", { name: "Recent searches" })).toContainText(PRIVATE_QUERY);

    accounts.revoke();
    await tabB.goto("/cart");
    await expect(main(tabB).getByRole("heading", { name: "Sign in to see food at your campus" })).toBeVisible();
    await tabA.goto("/cart");
    await expect(main(tabA).getByRole("heading", { name: "Sign in to see food at your campus" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a previous account's in-flight order read cannot block the new account", async ({ browser }) => {
  const context = await browser.newContext();
  const accounts = await mockAccountSwitch(context);
  const tabA = await context.newPage();
  const tabB = await context.newPage();

  try {
    await tabA.goto("/");
    accounts.holdAOrders();
    await tabB.goto("/orders");
    await expect.poll(accounts.accountAOrdersStarted).toBe(true);

    accounts.switchTo(ACCOUNT_B);
    await notifySessionChanged(tabA);
    await expect.poll(accounts.accountBReads).toBeGreaterThan(0);
    await expect(main(tabB).getByText("Your orders will appear here after checkout.")).toBeVisible();

    accounts.releaseAOrders();
    await expect(main(tabB).getByText("Your orders will appear here after checkout.")).toBeVisible();
    await expect(tabB.getByRole("link", { name: /Midnight Biryani/ })).toHaveCount(0);
  } finally {
    accounts.releaseAOrders();
    await context.close();
  }
});
