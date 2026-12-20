import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "quad:preferences";

async function completeOnboarding(page: Page, hubName: "Gate 2" | "Hostel B Lobby") {
  await page.goto("/");
  await page.getByRole("link", { name: "Set up campus" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Set up your campus" })).toBeVisible();

  await page.getByRole("radio", { name: /Quad Demo Campus/ }).check();
  await page.getByRole("radio", { name: new RegExp(`^${hubName}`) }).check();
  await page.getByRole("radio", { name: "Vegetarian" }).check();
  await page.getByRole("radio", { name: "Up to ₹150" }).check();
  await page.getByRole("button", { name: "Save and see food" }).click();

  await expect(page).toHaveURL("/");
}

async function expectGate2Preview(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Pickup at Gate 2" })).toBeVisible();
  const meal = page.getByRole("article", { name: "Spicy Paneer Rice Bowl" });
  await expect(meal).toContainText("Midnight Biryani");
  await expect(meal).toContainText("₹129");
  await expect(meal).toContainText("Packaging ₹5 · Tax ₹6");
  const pool = page.getByRole("article", { name: "Demo · Midnight Biryani" });
  await expect(pool).toContainText("3 joined");
  await expect(pool).toContainText("Gate 2");
  await expect(pool.locator("dl div")).toHaveText([
    /Delivery each now\s*₹10$/,
    /Spicy Paneer Rice Bowl total now\s*₹150$/,
    /Total as the fourth student\s*₹140$/,
  ]);
  await expect(pool).toContainText("With 4 students, delivery would be ₹0 each.");
  // No interactive join or countdown without real membership.
  await expect(pool.getByRole("button")).toHaveCount(0);
  await expect(pool).not.toContainText(/closes in/i);
}

test("first visit prompts for campus setup and saves the hub", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Choose a campus and pickup hub to see nearby food.")).toBeVisible();

  await completeOnboarding(page, "Gate 2");
  await expectGate2Preview(page);
  await expect(page.getByText("Vegetarian · Up to ₹150 a meal")).toBeVisible();
  await expect(page.getByText(/projected total fits your budget/)).toBeVisible();
  await expect(page.getByText("Fits your vegetarian preference")).toBeVisible();
  await expect(page.getByRole("main").getByText("Simulated", { exact: true }).first()).toBeVisible();
});

test("budget feedback uses the projected total", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  await page.getByRole("link", { name: "Edit preferences" }).click();
  await page.getByRole("radio", { name: "Up to ₹100" }).check();
  await page.getByRole("button", { name: /Save/ }).click();
  await expect(page.getByText(/projected total exceeds your budget/)).toBeVisible();
});

test("onboarding requires a pickup hub", async ({ page }) => {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Save and see food" }).click();
  await expect(page.getByText("Choose a pickup hub to continue.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Gate 2/ })).toBeFocused();
  await expect(page).toHaveURL("/onboarding");
});

test("saved hub and preferences survive reload", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  await page.reload();
  await expectGate2Preview(page);
  await expect(page.getByText("Vegetarian · Up to ₹150 a meal")).toBeVisible();
});

test("editing preferences starts from saved values", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  await page.getByRole("link", { name: "Edit preferences" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Campus and preferences" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Gate 2/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Vegetarian" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Up to ₹150" })).toBeChecked();

  await page.getByRole("radio", { name: "No preference" }).check();
  await page.getByRole("radio", { name: "No limit" }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("No dietary or budget preferences")).toBeVisible();
});

test("hub switch shows the empty state and recovers to Gate 2", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");

  const trigger = page.getByRole("button", { name: /change pickup hub/i });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Change pickup hub" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /^Hostel B Lobby/ }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await expect(page.getByRole("heading", { level: 1, name: "Pickup at Hostel B Lobby" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No active pools at this hub" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);

  // The switch persists.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Pickup at Hostel B Lobby" })).toBeVisible();

  await page.getByRole("button", { name: "Switch to Gate 2" }).click();
  await expectGate2Preview(page);
  await expect(page.getByRole("heading", { level: 1, name: "Pickup at Gate 2" })).toBeFocused();
});

test("hub dialog closes with Escape and returns focus", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  const trigger = page.getByRole("button", { name: /change pickup hub/i });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Change pickup hub" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const [label, value] of [
  ["malformed JSON", "{not json"],
  ["unknown hub", JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-9" })],
  ["wrong shape", JSON.stringify({ hub: "gate-2" })],
] as const) {
  test(`recovers from invalid storage: ${label}`, async ({ page }) => {
    await page.addInitScript(
      ([key, stored]) => {
        if (!sessionStorage.getItem("seeded")) {
          localStorage.setItem(key, stored);
          sessionStorage.setItem("seeded", "1");
        }
      },
      [STORAGE_KEY, value],
    );
    await page.goto("/");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("couldn't read your saved campus settings");

    await page.getByRole("link", { name: "Set up campus" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("starts fresh");
    await page.getByRole("radio", { name: /^Gate 2/ }).check();
    await page.getByRole("button", { name: "Save and see food" }).click();
    await expectGate2Preview(page);

    await page.reload();
    await expectGate2Preview(page);
  });
}

test("invalid optional fields are dropped without blocking home", async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        campusId: "quad-demo-campus",
        hubId: "gate-2",
        dietary: "carnivore",
        budgetPaise: -5,
      }),
    );
  }, STORAGE_KEY);
  await page.goto("/");
  await expectGate2Preview(page);
  await expect(page.getByText("No dietary or budget preferences")).toBeVisible();
});

test("page has no horizontal overflow", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  for (const path of ["/", "/onboarding"]) {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(0);
  }
});
