import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Two groups:
 * - "demo, integrated" runs against Worker B's real API in demo mode (no credentials).
 * - "account, mocked" stubs /api/session and /api/cart with route mocks, because
 *   account mode needs Supabase credentials this environment doesn't have.
 */

const PREFERENCES_KEY = "quad:preferences";

async function seedHub(page: Page, hubId: "gate-2" | "hostel-b" = "gate-2", extra: object = {}) {
  await page.addInitScript(
    ([key, value]) => {
      // Seed once per tab so later hub changes and reloads keep the user's choice.
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem(key, value);
        sessionStorage.setItem("seeded", "1");
      }
    },
    [
      PREFERENCES_KEY,
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId, dietary: null, budgetPaise: null, ...extra }),
    ] as const,
  );
}

function main(page: Page) {
  return page.getByRole("main");
}

async function openCart(page: Page) {
  // The header cart works at every width; the mobile bottom bar has no cart tab.
  await page.getByRole("banner").getByRole("link", { name: /^Cart/ }).click();
  await expect(main(page).getByRole("heading", { level: 1, name: /Your cart/ })).toBeVisible();
}

async function switchHub(page: Page, hubName: RegExp) {
  await page.getByRole("button", { name: /change pickup hub/i }).click();
  const dialog = page.getByRole("dialog", { name: "Change pickup hub" });
  await dialog.getByRole("button", { name: hubName }).click();
  await expect(dialog).toBeHidden();
}

test.describe("demo, integrated", () => {
  test("first visit: navigation reaches every destination", async ({ page, isMobile }) => {
    await page.goto("/");
    await expect(main(page).getByRole("link", { name: /Set up campus manually/ })).toBeVisible();
    // Desktop: sidebar with Settings under Personal. Mobile: bottom bar ending in Profile.
    const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    const profile = isMobile ? "Profile" : "Settings";
    for (const name of ["Home", "Explore", "Food Guide", isMobile ? "Pools" : "Smart Pools", profile]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: /^Account/ })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: /^Cart/ })).toBeVisible();
    await nav.getByRole("link", { name: /^Explore/ }).click();
    await expect(main(page).getByRole("heading", { name: "Choose a campus and pickup hub" })).toBeVisible();
    await nav.getByRole("link", { name: profile, exact: true }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });

  test("home lists hub restaurants and keeps the Gate 2 preview", async ({ page }) => {
    await seedHub(page);
    await page.goto("/");
    await expect(main(page).getByRole("heading", { name: /Restaurants at Gate 2/ })).toBeVisible();
    await expect(main(page).getByRole("article", { name: "Night Owl Rolls" })).toBeVisible();
    await expect(page.getByRole("article", { name: "Demo · Midnight Biryani" })).toContainText(
      "With 4 students, delivery would be ₹0 each.",
    );
    await main(page).getByRole("navigation", { name: "Categories" }).getByRole("link", { name: "Rolls" }).click();
    await expect(page).toHaveURL(/\/explore\?category=Rolls/);
    await expect(main(page).getByRole("article", { name: "Night Owl Rolls" })).toBeVisible();
    await expect(main(page).getByRole("article", { name: "Green Tiffin" })).toHaveCount(0);
  });

  test("home leads with food rails, pools and a lunch suggestion", async ({ page }) => {
    await seedHub(page);
    await page.goto("/");
    const popular = main(page).getByRole("region", { name: /Popular at Gate 2/ });
    await expect(popular.getByRole("listitem")).not.toHaveCount(0);
    const firstImage = popular.locator("img").first();
    await expect
      .poll(() => firstImage.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await expect(main(page).getByRole("region", { name: /Meals under ₹150/ })).toContainText("est. total");
    await expect(main(page).getByRole("link", { name: /Lunch between lectures|Planning tomorrow/ })).toHaveAttribute(
      "href",
      /\/zero-wait\?hub=gate-2&time=13:00/,
    );
    await expect(main(page).getByRole("heading", { name: /Pools at Gate 2/ })).toBeVisible();
  });

  test("TISS hubs show campus context on Home", async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(
        key,
        JSON.stringify({ version: 1, campusId: "tiss-main", hubId: "tiss-main-gate", dietary: null, budgetPaise: null }),
      );
    }, PREFERENCES_KEY);
    await page.goto("/");
    await expect(main(page).getByRole("link", { name: /Pickup at Main Campus · Main Gate/ })).toBeVisible();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(/What’s cooking at TISS\?|Lunch before your next lecture/);
    await expect(main(page).getByRole("link", { name: /Explore New Campus/ })).toHaveAttribute("href", "/campus?hub=tiss-new-gate");
    await expect(main(page).getByRole("heading", { name: /Restaurants at Main Campus · Main Gate/ })).toBeVisible();
  });

  test("a hub without restaurants offers labelled demo browsing and a switch", async ({ page }) => {
    await seedHub(page, "hostel-b");
    await page.goto("/");
    await expect(main(page).getByRole("heading", { name: "No active pools at this hub" })).toBeVisible();
    const browse = main(page).getByRole("region", { name: /Browse Gate 2.s menu/ });
    await expect(browse).toContainText("Demo browsing");
    await expect(browse.getByRole("listitem")).not.toHaveCount(0);
    // Nothing here is orderable from Hostel B: no product articles or add buttons.
    await expect(main(page).getByRole("article")).toHaveCount(0);
    await expect(main(page).getByRole("link", { name: "Choose another hub" })).toBeVisible();
    await main(page).getByRole("button", { name: "Switch to Gate 2" }).click();
    await expect(main(page).getByRole("heading", { level: 1 })).toBeFocused();
    await expect(main(page).getByRole("link", { name: /Pickup at Gate 2/ })).toBeVisible();
  });

  test("project-owned food images load on home, explore, menus and cart", async ({ page }) => {
    await seedHub(page);
    for (const path of ["/", "/restaurant/midnight-biryani"]) {
      await page.goto(path);
      const image = main(page).locator("img:visible").first();
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }

    await page.goto("/explore");
    const restaurants = main(page).locator('section[aria-labelledby="restaurants-title"] article');
    await expect(restaurants).toHaveCount(8);
    for (let index = 0; index < (await restaurants.count()); index += 1) {
      const card = restaurants.nth(index);
      await card.scrollIntoViewIfNeeded();
      const image = card.locator("img:visible");
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }

    const dishes = main(page).locator('li[id^="item-"]');
    await expect(dishes).toHaveCount(30);
    for (let index = 0; index < (await dishes.count()); index += 1) {
      const row = dishes.nth(index);
      await row.scrollIntoViewIfNeeded();
      const image = row.locator("img:visible");
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }

    await main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" }).click();
    await openCart(page);
    const cartImage = main(page).locator("img:visible").first();
    await expect(cartImage).toBeVisible();
    await expect
      .poll(() => cartImage.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    await page.goto("/food-guide");
    const composer = main(page).getByRole("textbox", { name: "Tell Food Guide what you're craving" });
    await composer.fill("Find something filling");
    await composer.press("Enter");
    const guideCard = main(page).getByRole("article").first();
    const guideImage = guideCard.locator("img:visible");
    await expect(guideImage).toBeVisible();
    await expect
      .poll(() => guideImage.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  });

  test("explore filters by search, dietary, budget and availability", async ({ page }) => {
    await seedHub(page);
    await page.goto("/explore");
    const search = main(page).getByRole("searchbox", { name: "Search dishes or restaurants" });
    await search.fill("biryani");
    await expect(main(page).locator("#item-veg-dum-biryani")).toBeVisible();
    await expect(main(page).locator("#item-masala-dosa")).toHaveCount(0);
    await expect(page).toHaveURL(/q=biryani/);

    await main(page).getByRole("group", { name: "Dietary" }).getByRole("button", { name: "Vegetarian" }).click();
    await expect(main(page).locator("#item-chicken-dum-biryani")).toHaveCount(0);
    await expect(main(page).locator("#item-veg-dum-biryani")).toBeVisible();

    await main(page).getByRole("button", { name: "Clear filters" }).first().click();
    await expect(search).toHaveValue("");
    await expect(main(page).locator("#item-mutton-biryani")).toBeVisible();

    await main(page).getByRole("button", { name: "Available now" }).click();
    await expect(main(page).locator("#item-mutton-biryani")).toHaveCount(0);

    // Under ₹150 compares the complete solo estimate (item, packaging, tax and ₹40 delivery).
    await main(page).getByRole("group", { name: /Budget/ }).getByRole("button", { name: "Under ₹150" }).click();
    await expect(main(page).locator("#item-chana-chaat-salad")).toBeVisible(); // ₹75 + ₹3 + ₹3.75 + ₹40
    await expect(main(page).locator("#item-spicy-paneer-rice-bowl")).toHaveCount(0); // ₹180 solo

    await search.fill("zzzz");
    await expect(main(page).getByText("No meals match these filters.")).toBeVisible();
  });

  test("restaurant menu, quantity controls and cart breakdown persist across reload", async ({ page }) => {
    await seedHub(page);
    await page.goto("/restaurant/midnight-biryani");
    await expect(main(page).getByRole("heading", { level: 1, name: "Midnight Biryani" })).toBeVisible();
    await expect(main(page).locator("#item-mutton-biryani")).toContainText("Unavailable right now");
    await expect(main(page).getByRole("button", { name: "Add Mutton Biryani" })).toHaveCount(0);

    await main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" }).click();
    await main(page).getByRole("button", { name: "Increase Spicy Paneer Rice Bowl" }).click();
    await expect(main(page).getByRole("group", { name: "Spicy Paneer Rice Bowl quantity" })).toContainText("2");
    await expect(main(page).getByRole("link", { name: /2 items.*View cart/ })).toBeVisible();

    await page.reload();
    await expect(main(page).getByRole("group", { name: "Spicy Paneer Rice Bowl quantity" })).toContainText("2");

    await openCart(page);
    await expect(main(page).getByText("Demo cart")).toBeVisible();
    const estimate = main(page).getByRole("region", { name: /Price estimate/ });
    await expect(estimate.locator("dl > div")).toHaveText([
      /Items\s*₹258$/,
      /Packaging\s*₹10$/,
      /Tax\s*₹12$/,
      /Delivery, solo\s*₹40$/,
      /Estimated total\s*₹320$/,
    ]);
    await expect(estimate).toContainText("Checkout happens through a pool");
    await expect(main(page).getByRole("button", { name: /checkout|place order|pay/i })).toHaveCount(0);

    await main(page).getByRole("button", { name: "Decrease Spicy Paneer Rice Bowl" }).click();
    await expect(estimate).toContainText(/Estimated total\s*₹180/);
    await main(page).getByRole("button", { name: "Remove Spicy Paneer Rice Bowl" }).click();
    await expect(main(page).getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  });

  test("adding from another restaurant asks before replacing the cart", async ({ page }) => {
    await seedHub(page);
    await page.goto("/restaurant/midnight-biryani");
    await main(page).getByRole("button", { name: "Add Veg Dum Biryani" }).click();

    await page.goto("/restaurant/night-owl-rolls");
    await expect(main(page)).toContainText("Your cart has items from Midnight Biryani");
    await main(page).getByRole("button", { name: "Add Paneer Tikka Roll" }).click();
    const dialog = page.getByRole("dialog", { name: "Start a new cart?" });
    await expect(dialog.getByRole("button", { name: "Keep current cart" })).toBeFocused();
    await dialog.getByRole("button", { name: "Keep current cart" }).click();
    await expect(dialog).toBeHidden();
    await expect(main(page).getByRole("button", { name: "Add Paneer Tikka Roll" })).toBeVisible();

    await main(page).getByRole("button", { name: "Add Paneer Tikka Roll" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await main(page).getByRole("button", { name: "Add Paneer Tikka Roll" }).click();
    await dialog.getByRole("button", { name: "Start new cart" }).click();
    await openCart(page);
    await expect(main(page).getByRole("heading", { name: "Night Owl Rolls" })).toBeVisible();
    await expect(main(page)).toContainText("Paneer Tikka Roll");
    await expect(main(page)).not.toContainText("Veg Dum Biryani");
  });

  test("each hub keeps its own demo cart", async ({ page }) => {
    await seedHub(page);
    await page.goto("/restaurant/campus-dosa-co");
    await main(page).getByRole("button", { name: "Add Masala Dosa" }).click();

    await openCart(page);
    await switchHub(page, /^Hostel B Lobby/);
    await expect(main(page).getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
    await expect(main(page)).toContainText("Pickup at Hostel B Lobby");

    await switchHub(page, /^Gate 2/);
    await expect(main(page)).toContainText("Masala Dosa");
    await page.reload();
    await expect(main(page)).toContainText("Masala Dosa");
  });

  test("an unreadable stored cart is reset with a note", async ({ page }) => {
    await seedHub(page);
    await page.addInitScript(() => localStorage.setItem("quad:demo-cart:gate-2", "{broken"));
    await page.goto("/cart");
    await expect(main(page).getByRole("status").filter({ hasText: "couldn't be read" })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  });

  test("catalog failure shows a retry and recovers", async ({ page }) => {
    await seedHub(page);
    let fail = true;
    await page.route("**/api/catalog?*", (route) =>
      fail
        ? route.fulfill({ status: 500, json: { error: { code: "internal_error", message: "Nope" } } })
        : route.fallback(),
    );
    await page.goto("/explore");
    await expect(main(page).getByRole("alert")).toContainText("Couldn't load restaurants.");
    fail = false;
    await main(page).getByRole("button", { name: "Try again" }).click();
    await expect(main(page).getByRole("article", { name: "Midnight Biryani" })).toBeVisible();
  });

  test("marketplace pages have no horizontal overflow", async ({ page }) => {
    await seedHub(page);
    for (const path of ["/", "/explore", "/restaurant/midnight-biryani", "/cart", "/login"]) {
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

type Line = { itemId: string; quantity: number };

const PANEER = { price: 12900, packaging: 500, tax: 600 };

function quoteFor(lines: Line[]) {
  if (lines.length === 0) return null;
  const qty = lines.reduce((n, l) => n + l.quantity, 0);
  const subtotalPaise = PANEER.price * qty;
  const packagingPaise = PANEER.packaging * qty;
  const taxPaise = PANEER.tax * qty;
  return {
    participants: 1,
    subtotalPaise,
    packagingPaise,
    taxPaise,
    discountPaise: 0,
    deliveryFeePaise: 4000,
    totalPaise: subtotalPaise + packagingPaise + taxPaise + 4000,
  };
}

/** Mocks a signed-in account with a server cart. Only the paneer bowl is used. */
async function mockAccount(page: Page, opts: { putHandler?: (route: Route, body: { version: number; lines: Line[] }) => Promise<boolean> } = {}) {
  const server = { version: 3, lines: [] as Line[] };
  const cart = () => ({
    hubId: "gate-2",
    restaurantId: server.lines.length ? "midnight-biryani" : null,
    lines: server.lines,
    version: server.version,
    quote: quoteFor(server.lines),
  });
  let signedIn = true;
  const preferences = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };

  await page.route("**/api/session", (route) => {
    const method = route.request().method();
    if (method === "DELETE") signedIn = false;
    return route.fulfill({
      json: { mode: "account", signedIn, preferences: signedIn ? preferences : null },
    });
  });
  await page.route("**/api/cart*", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: cart() });
    const body = route.request().postDataJSON() as { version: number; lines: Line[] };
    if (opts.putHandler && (await opts.putHandler(route, body))) return;
    if (body.version !== server.version) {
      return route.fulfill({ status: 409, json: { error: { code: "stale_version", message: "Stale" } } });
    }
    server.lines = body.lines;
    server.version += 1;
    return route.fulfill({ json: cart() });
  });
  return server;
}

test.describe("account, mocked", () => {
  test("uses the server cart and quote, never the demo cart", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        "quad:demo-cart:gate-2",
        JSON.stringify({ v: 1, restaurantId: "campus-dosa-co", lines: [{ itemId: "masala-dosa", quantity: 1 }], version: 1 }),
      ),
    );
    const server = await mockAccount(page);
    await page.goto("/restaurant/midnight-biryani");
    await main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" }).click();
    await expect.poll(() => server.lines).toEqual([{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }]);

    await openCart(page);
    await expect(main(page).getByText("Demo cart")).toHaveCount(0);
    await expect(main(page)).not.toContainText("Masala Dosa");
    await expect(main(page).getByRole("region", { name: /Price estimate/ })).toContainText(/Estimated total\s*₹180/);
  });

  test("a stale version reloads the latest cart and explains why", async ({ page }) => {
    const server = await mockAccount(page);
    await page.goto("/restaurant/midnight-biryani");
    await expect(main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" })).toBeEnabled();
    // Another window changes the cart.
    server.lines = [{ itemId: "spicy-paneer-rice-bowl", quantity: 3 }];
    server.version += 1;

    await main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" }).click();
    await expect(main(page).getByRole("status").filter({ hasText: "changed in another window" })).toBeVisible();
    await expect(main(page).getByRole("group", { name: "Spicy Paneer Rice Bowl quantity" })).toContainText("3");
  });

  test("a failed save rolls back and shows an error", async ({ page }) => {
    await mockAccount(page, {
      putHandler: async (route) => {
        await route.fulfill({ status: 500, json: { error: { code: "internal_error", message: "x" } } });
        return true;
      },
    });
    await page.goto("/restaurant/midnight-biryani");
    await main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" }).click();
    await expect(main(page).getByRole("alert").filter({ hasText: "Couldn't save your cart" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Add Spicy Paneer Rice Bowl" })).toBeVisible();
  });

  test("sign-in errors, sign-in and sign-out", async ({ page }) => {
    let signedIn = false;
    await page.route("**/api/session", async (route) => {
      const method = route.request().method();
      if (method === "POST") {
        const { password } = route.request().postDataJSON() as { password: string };
        if (password !== "correct") {
          return route.fulfill({ status: 401, json: { error: { code: "invalid_credentials", message: "x" } } });
        }
        signedIn = true;
      }
      if (method === "DELETE") signedIn = false;
      return route.fulfill({
        json: {
          mode: "account",
          signedIn,
          preferences: signedIn
            ? { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null }
            : null,
        },
      });
    });
    await page.route("**/api/cart*", (route) =>
      route.fulfill({ json: { hubId: "gate-2", restaurantId: null, lines: [], version: 0, quote: null } }),
    );

    await page.goto("/");
    // Signed out: the entry offers Quick Demo and sign-in.
    await expect(main(page).getByRole("button", { name: /Start Quick Demo/ })).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login#sign-in");

    await page.goto("/login?next=/explore");
    await expect(main(page).getByRole("link", { name: "Continue in demo mode" })).toHaveCount(0);
    await main(page).getByRole("button", { name: "Sign in" }).click();
    await expect(main(page).getByRole("alert")).toHaveText("Enter an email address and password.");
    await main(page).getByLabel("Email").fill("student@example.test");
    await main(page).getByLabel("Password").fill("wrong");
    await main(page).getByRole("button", { name: "Sign in" }).click();
    await expect(main(page).getByRole("alert")).toHaveText("That email and password don't match a test account.");

    await main(page).getByLabel("Password").fill("correct");
    await main(page).getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/explore$/);
    await expect(main(page).getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();

    await page.goto("/login");
    await main(page).getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/");
    await expect(main(page).getByRole("button", { name: /Start Quick Demo/ })).toBeVisible();
  });

  test("login ignores off-site redirects", async ({ page }) => {
    await page.route("**/api/session", (route) =>
      route.fulfill({
        json:
          route.request().method() === "POST"
            ? { mode: "account", signedIn: true, preferences: null }
            : { mode: "account", signedIn: false, preferences: null },
      }),
    );
    await page.goto("/login?next=//evil.example");
    await main(page).getByLabel("Email").fill("student@example.test");
    await main(page).getByLabel("Password").fill("x");
    await main(page).getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/");
  });
});
