import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence groups:
 * - "dashboard, integrated" uses Worker B's real /api/admin/analytics in demo
 *   mode: the synthetic dataset, and observed data refused without accounts.
 * - "dashboard, mocked" stubs session and analytics responses for signed-in
 *   student and admin permissions.
 */

function main(page: Page) {
  return page.getByRole("main");
}

async function seedHub(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null }),
    );
  });
}

test.describe("dashboard, integrated", () => {
  test("the competition demo is clearly synthetic and fully rendered", async ({ page }) => {
    await seedHub(page);
    await page.goto("/admin");
    await expect(main(page).getByRole("heading", { level: 1, name: "Campus dashboard" })).toBeVisible();
    await expect(main(page).getByRole("tab", { name: "Competition demo" })).toHaveAttribute("aria-selected", "true");
    await expect(main(page)).toContainText("Synthetic competition data.");
    for (const group of ["Pooling", "Students and savings", "Food Guide", "Checkout"]) {
      await expect(main(page).getByRole("heading", { name: group, exact: true })).toBeVisible();
    }
    const savings = main(page).getByRole("listitem").filter({ hasText: "Estimated delivery-fee savings" });
    await expect(savings).toContainText("Synthetic estimate");
    await expect(main(page).getByText("Observed", { exact: true })).toHaveCount(1); // only the tab
    await expect(savings).toContainText("₹");
    await savings.getByText("How it's measured").click();
    await expect(savings.locator("details p")).not.toBeEmpty();

    // Chart has an accessible table alternative.
    await main(page).getByText("View as table").click();
    await expect(main(page).getByRole("table", { name: /per day/ })).toBeVisible();
    await expect(main(page).getByRole("table", { name: /Popular restaurants/ })).toBeVisible();
    await expect(main(page)).toContainText("fewer than 3 orders are left out for privacy");
  });

  test("range filters refetch", async ({ page }) => {
    await seedHub(page);
    const ranges: string[] = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (url.pathname === "/api/admin/analytics") ranges.push(url.searchParams.get("range")!);
    });
    await page.goto("/admin");
    await expect(main(page).getByRole("heading", { name: "Pooling" })).toBeVisible();
    await main(page).getByRole("button", { name: "7 days" }).click();
    await expect(main(page).getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => ranges).toContain("7d");
  });

  test("observed data is refused without accounts and offers the demo", async ({ page }) => {
    await seedHub(page);
    await page.goto("/admin");
    await main(page).getByRole("tab", { name: "Observed" }).click();
    await expect(main(page).getByRole("heading", { name: "Observed data needs accounts" })).toBeVisible();
    await main(page).getByRole("button", { name: "View competition demo" }).click();
    await expect(main(page)).toContainText("Synthetic competition data.");
  });

  test("keyboard reaches tabs, ranges and series toggles", async ({ page }) => {
    await seedHub(page);
    await page.goto("/admin");
    await expect(main(page).getByRole("heading", { name: "Pooling" })).toBeVisible();
    await main(page).getByRole("button", { name: "All time" }).focus();
    await page.keyboard.press("Enter");
    await expect(main(page).getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "true");
    const series = main(page).getByRole("group", { name: "Chart series" }).getByRole("button", { name: "Food Guide searches" });
    await series.focus();
    await page.keyboard.press("Enter");
    await expect(main(page).getByRole("heading", { name: "Food Guide searches per day" })).toBeVisible();
  });

  test("no horizontal overflow", async ({ page }) => {
    await seedHub(page);
    await page.goto("/admin");
    await expect(main(page).getByRole("heading", { name: "Pooling" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

const preferences = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };

test.describe("dashboard, mocked", () => {
  test("a student is refused observed data (mocked)", async ({ page }) => {
    await page.route("**/api/session", (route) =>
      route.fulfill({ json: { mode: "account", signedIn: true, role: "student", preferences } }),
    );
    await page.route("**/api/cart*", (route) =>
      route.fulfill({ json: { hubId: "gate-2", restaurantId: null, lines: [], version: 0, quote: null } }),
    );
    await page.route("**/api/admin/analytics?*dataset=observed*", (route) =>
      route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Administrators only." } } }),
    );
    await page.goto("/admin");
    await expect(main(page).getByRole("tab", { name: "Competition demo" })).toHaveAttribute("aria-selected", "true");
    await main(page).getByRole("tab", { name: "Observed" }).click();
    await expect(main(page).getByRole("heading", { name: "Administrators only" })).toBeVisible();
  });

  test("a signed-out visitor is asked to sign in for observed data (mocked)", async ({ page }) => {
    await page.route("**/api/session", (route) =>
      route.fulfill({ json: { mode: "account", signedIn: false, role: null, preferences: null } }),
    );
    await page.route("**/api/admin/analytics?*dataset=observed*", (route) =>
      route.fulfill({ status: 401, json: { error: { code: "unauthenticated", message: "Sign in." } } }),
    );
    await page.goto("/admin");
    await main(page).getByRole("tab", { name: "Observed" }).click();
    await expect(main(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=/admin");
  });

  test("an admin starts on observed data, without the synthetic banner (mocked)", async ({ page }) => {
    await page.route("**/api/session", (route) =>
      route.fulfill({ json: { mode: "account", signedIn: true, role: "admin", preferences } }),
    );
    await page.route("**/api/cart*", (route) =>
      route.fulfill({ json: { hubId: "gate-2", restaurantId: null, lines: [], version: 0, quote: null } }),
    );
    await page.route("**/api/admin/analytics?*", async (route) => {
      const real = await route.fetch({ url: route.request().url().replace("dataset=observed", "dataset=synthetic") });
      const body = await real.json();
      await route.fulfill({ json: { ...body, dataset: "observed" } });
    });
    await page.goto("/admin");
    await expect(main(page).getByRole("tab", { name: "Observed" })).toHaveAttribute("aria-selected", "true");
    await expect(main(page).getByRole("heading", { name: "Pooling" })).toBeVisible();
    await expect(main(page)).not.toContainText("Synthetic competition data.");
  });
});
