import { expect, test, type Page } from "@playwright/test";

const PREFS_KEY = "quad:preferences";
const prefs = (campusId: string, hubId: string) =>
  JSON.stringify({ version: 1, campusId, hubId, dietary: null, budgetPaise: null });
const main = (page: Page) => page.getByRole("main");

async function seed(page: Page, entries: Record<string, string>) {
  await page.addInitScript((values) => {
    if (sessionStorage.getItem("seeded")) return;
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    sessionStorage.setItem("seeded", "1");
  }, entries);
}

test.describe("campus map", () => {
  test("schematic, pins, panel and list alternative", async ({ page }) => {
    await seed(page, { [PREFS_KEY]: prefs("tiss-main", "tiss-main-gate") });
    await page.goto("/campus");
    await expect(main(page).getByRole("heading", { level: 1, name: /Campus map/ })).toBeVisible();
    await expect(main(page).getByText("Schematic, not to scale.")).toBeVisible();
    await expect(main(page).getByText(/Positions are illustrative\. Exact pickup spots are being verified\./)).toBeVisible();

    const directions = main(page).getByRole("link", { name: /Directions to TISS \(institution address\)/ });
    await expect(directions).toHaveAttribute("href", /google\.com\/maps\/search.*V\.N\.%20Purav%20Marg/);

    // The current hub is selected by default.
    await expect(main(page).getByRole("heading", { level: 2, name: "Main Campus · Main Gate" })).toBeVisible();
    await expect(main(page).getByText("Your pickup point", { exact: true })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Set as my pickup point" })).toHaveCount(0);

    // Pins are named buttons with campus context.
    const pin = main(page).getByRole("button", { name: "New Campus · Hostel 5", exact: true });
    await pin.click();
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    const panel = main(page).getByRole("region", { name: "New Campus · Hostel 5" });
    await expect(panel).toContainText("Proposed pickup point · access details not yet verified");
    await expect(panel).toContainText(/No active pools right now|\d+ active pools?/);
    await expect(panel.getByRole("link", { name: /See windows at Hostel 5/ })).toHaveAttribute(
      "href",
      "/zero-wait?hub=tiss-new-hostel-5",
    );
    await expect(panel.getByRole("link", { name: "Browse DineTogether" })).toHaveAttribute("href", "/dine-together");
    await expect(page).toHaveURL(/\/campus\?hub=tiss-new-hostel-5$/);

    // List alternative: grouped by campus, moves focus to the panel heading.
    const list = main(page).getByRole("region", { name: "All pickup points" });
    await expect(list.getByRole("region", { name: /^Main Campus/ }).getByRole("button")).toHaveCount(7);
    await expect(list.getByRole("region", { name: /^New Campus/ }).getByRole("button")).toHaveCount(4);
    await list.getByRole("button", { name: /^Main Campus · Quadrangle/ }).click();
    await expect(main(page).getByRole("heading", { level: 2, name: "Main Campus · Quadrangle" })).toBeFocused();
  });

  test("set as my pickup point explains a cart conflict before saving", async ({ page }) => {
    await seed(page, {
      [PREFS_KEY]: prefs("quad-demo-campus", "gate-2"),
      "quad:demo-cart:gate-2": JSON.stringify({
        v: 1,
        restaurantId: "midnight-biryani",
        lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 2 }],
        version: 1,
      }),
    });
    await page.goto("/campus?hub=tiss-main-quadrangle");
    const panel = main(page).getByRole("region", { name: "Main Campus · Quadrangle" });
    await panel.getByRole("button", { name: "Set as my pickup point" }).click();
    await expect(panel.getByRole("heading", { name: "Switch to Main Campus · Quadrangle?" })).toBeFocused();
    await expect(panel).toContainText("Each pickup point keeps its own cart. Your 2 items at Gate 2 stay there");

    await panel.getByRole("button", { name: "Keep Gate 2" }).click();
    expect(await page.evaluate((k) => localStorage.getItem(k), PREFS_KEY)).toContain("gate-2");

    await panel.getByRole("button", { name: "Set as my pickup point" }).click();
    await panel.getByRole("button", { name: "Switch and save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Pickup point set to Main Campus · Quadrangle." })).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), PREFS_KEY)).toContain("tiss-main-quadrangle");
    // The Gate 2 cart was not moved.
    expect(await page.evaluate(() => localStorage.getItem("quad:demo-cart:gate-2"))).toContain("spicy-paneer-rice-bowl");
    expect(await page.evaluate(() => localStorage.getItem("quad:demo-cart:tiss-main-quadrangle"))).toBeNull();
  });

  test("campus chooser, Main Campus above New Campus, and two distinct Main Gates", async ({ page }) => {
    await seed(page, { [PREFS_KEY]: prefs("tiss-main", "tiss-main-gate") });
    await page.goto("/campus");
    const chooser = main(page).getByRole("group", { name: "Choose a campus" });
    await expect(chooser.getByRole("button")).toHaveText([/^Main Campus/, /^New Campus/]);
    await expect(chooser.getByRole("button", { name: /^Main Campus/ })).toHaveAttribute("aria-pressed", "true");

    // North up: every Main Campus pin sits above every New Campus pin.
    const map = main(page).getByRole("group", { name: /TISS Mumbai campus map/ });
    const tops = async (prefix: string) =>
      Promise.all(
        (await map.getByRole("button", { name: new RegExp(`^${prefix} ·`) }).filter({ visible: true }).all()).map(
          async (pin) => (await pin.boundingBox())!.y,
        ),
      );
    const mainTops = await tops("Main Campus");
    const newTops = await tops("New Campus");
    expect(mainTops).toHaveLength(7);
    expect(newTops).toHaveLength(4);
    expect(Math.max(...mainTops)).toBeLessThan(Math.min(...newTops));

    // Both gates are named with their campus and never merge.
    await expect(map.getByRole("button", { name: "Main Campus · Main Gate, your pickup point" }).filter({ visible: true })).toHaveCount(1);
    await expect(map.getByRole("button", { name: "New Campus · Main Gate", exact: true }).filter({ visible: true })).toHaveCount(1);

    await chooser.getByRole("button", { name: /^New Campus/ }).click();
    await expect(main(page).getByRole("heading", { level: 2, name: "New Campus · Main Gate" })).toBeVisible();
    await expect(page).toHaveURL(/hub=tiss-new-gate/);

    // Public dining venues from the TISS scenario.
    const dining = main(page).getByRole("region", { name: /Public dining venues/ });
    await expect(dining).toContainText("Open lunch table");
    await expect(dining).toContainText("Main Campus · Quadrangle");
    await expect(dining).toContainText("Amphitheatre momo meetup");
    await expect(main(page).getByText("Schematic, not to scale.")).toBeVisible();
  });

  test("no horizontal overflow at 360px", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await seed(page, { [PREFS_KEY]: prefs("tiss-main", "tiss-main-gate") });
    await page.goto("/campus");
    await expect(main(page).getByRole("heading", { level: 1, name: /Campus map/ })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("entry page", () => {
  test("offers Quick Demo, sign-in and Swiggy where available", async ({ page }) => {
    await page.route("**/api/session", (route) => route.fulfill({ json: { mode: "account", signedIn: false, preferences: null } }));
    await page.route("**/api/capabilities", (route) =>
      route.fulfill({ json: { accountMode: true, providers: { sarvam: "unconfigured", swiggy: "configured" }, demo: { scenarioVersion: 1 } } }),
    );
    await page.goto("/login");
    await expect(main(page).getByRole("heading", { level: 1, name: "What’s cooking at TISS?" })).toBeVisible();
    // Swiggy tokens belong to a Quad account; the chip leads to the full connection card.
    await expect(main(page).getByRole("link", { name: /Swiggy: needs a Quad account/ })).toHaveAttribute("href", "/discover");
    await expect(main(page).getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "#sign-in");
    await expect(main(page).getByRole("textbox", { name: "Email" })).toBeVisible();

    // Enter inside the sign-in form never starts the demo.
    await main(page).getByRole("textbox", { name: "Email" }).fill("someone@example.com");
    await main(page).getByRole("textbox", { name: "Email" }).press("Enter");
    expect(await page.evaluate(() => sessionStorage.getItem("quad:demo-tab"))).toBeNull();

    await main(page).getByRole("button", { name: /Start Quick Demo/ }).click();
    await expect(page).toHaveURL("/");
    const stored = await page.evaluate((k) => localStorage.getItem(k), PREFS_KEY);
    expect(JSON.parse(stored ?? "{}")).toMatchObject({ campusId: "tiss-main", hubId: "tiss-main-gate", budgetPaise: 15000 });
    expect(await page.evaluate(() => sessionStorage.getItem("quad:demo-tab"))).toBe("1");
    await expect(main(page).getByRole("link", { name: /Pickup at Main Campus · Main Gate/ })).toBeVisible();
  });

  test("hides Swiggy when the server can't offer it", async ({ page }) => {
    await page.route("**/api/capabilities", (route) =>
      route.fulfill({ json: { accountMode: false, providers: { sarvam: "unconfigured", swiggy: "unavailable" }, demo: { scenarioVersion: 1 } } }),
    );
    await page.goto("/login");
    await expect(main(page).getByRole("button", { name: /Start Quick Demo/ })).toBeVisible();
    await expect(main(page).getByRole("link", { name: /Swiggy/ })).toHaveCount(0);
  });

  test("the demo stays available when the account service is down", async ({ page }) => {
    await page.route("**/api/session", (route) =>
      route.fulfill({ status: 500, json: { error: { code: "internal", message: "Something went wrong." } } }),
    );
    await page.goto("/login");
    await expect(main(page).getByRole("alert")).toContainText("The account service isn't responding.");
    await main(page).getByRole("button", { name: /Start Quick Demo/ }).click();
    await expect(page).toHaveURL("/");
    await page.goto("/login");
    await expect(main(page).getByRole("heading", { level: 1, name: /Demo mode/ })).toBeVisible();
  });

  test("exit demo confirms, then clears only browser demo data", async ({ page }) => {
    await seed(page, {
      [PREFS_KEY]: prefs("tiss-main", "tiss-main-gate"),
      "quad:demo-cart:tiss-main-gate": JSON.stringify({ v: 1, restaurantId: null, lines: [], version: 0 }),
      "quad:demo-orders": "[]",
      "quad:avatar": "keep",
    });
    await page.goto("/login");
    await expect(main(page).getByRole("heading", { level: 1, name: /Demo mode/ })).toBeVisible();

    await main(page).getByRole("button", { name: "Exit demo" }).click();
    const dialog = page.getByRole("dialog", { name: "Exit the demo?" });
    await expect(dialog).toContainText("Demo carts and simulated orders");
    await dialog.getByRole("button", { name: "Stay in demo" }).click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate((k) => localStorage.getItem(k), PREFS_KEY)).not.toBeNull();

    await main(page).getByRole("button", { name: "Exit demo" }).click();
    await dialog.getByRole("button", { name: "Clear demo data and exit" }).click();
    await expect(page).toHaveURL("/login");
    const keys = await page.evaluate(() => Object.keys(localStorage));
    expect(keys.filter((k) => k === "quad:preferences" || k.startsWith("quad:demo-"))).toEqual([]);
    expect(keys).toContain("quad:avatar");
  });
});
