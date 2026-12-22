import { expect, test, type Page } from "@playwright/test";

const STORAGE_KEY = "quad:preferences";

const main = (page: Page) => page.getByRole("main");
const next = (page: Page) => main(page).getByRole("button", { name: "Next", exact: true });
const stepHeading = (page: Page, name: string) => main(page).getByRole("heading", { level: 2, name });

async function completeOnboarding(page: Page, hubName: "Gate 2" | "Hostel B Lobby") {
  await page.goto("/");
  await page.getByRole("link", { name: /Set up campus manually/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Set up your campus" })).toBeVisible();

  // Quad Demo Campus is the secondary, testing institution with a single campus.
  await page.getByRole("radio", { name: /Quad Demo Campus/ }).check();
  await next(page).click();
  await expect(stepHeading(page, "Choose a pickup point")).toBeFocused();
  await page.getByRole("radio", { name: new RegExp(`^${hubName}`) }).check();
  await next(page).click();
  await expect(stepHeading(page, "Food preferences")).toBeFocused();
  await page.getByRole("radio", { name: "Vegetarian" }).check();
  await page.getByRole("radio", { name: "Up to ₹150" }).check();
  await page.getByRole("button", { name: "Save and see food" }).click();

  await expect(page).toHaveURL("/");
}

/** Opens the editor at the pickup step and moves to preferences. */
async function editPreferences(page: Page) {
  await page.getByRole("link", { name: "Edit preferences" }).click();
  await expect(stepHeading(page, "Choose a pickup point")).toBeVisible();
  await next(page).click();
  await expect(stepHeading(page, "Food preferences")).toBeFocused();
}

async function expectGate2Preview(page: Page) {
  await expect(page.getByRole("main").getByRole("link", { name: /Pickup at Gate 2/ })).toBeVisible();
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
  await expect(page.getByRole("main").getByRole("button", { name: /Start Quick Demo/ })).toBeVisible();

  await completeOnboarding(page, "Gate 2");
  await expectGate2Preview(page);
  await expect(page.getByRole("main").getByText(/Vegetarian · ₹150 budget/)).toBeVisible();
  await expect(page.getByText(/projected total fits your budget/)).toBeVisible();
  await expect(page.getByText("Fits your vegetarian preference")).toBeVisible();
  await expect(page.getByRole("main").getByText("Simulated", { exact: true }).first()).toBeVisible();
});

test("budget feedback uses the projected total", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  await editPreferences(page);
  await page.getByRole("radio", { name: "Up to ₹100" }).check();
  await main(page).getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/projected total exceeds your budget/)).toBeVisible();
});

test("onboarding requires a pickup point", async ({ page }) => {
  await page.goto("/onboarding");
  await page.getByRole("radio", { name: /Quad Demo Campus/ }).check();
  await next(page).click();
  await next(page).click();
  await expect(page.getByText("Choose a pickup point to continue.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Gate 2/ })).toBeFocused();
  await expect(page).toHaveURL("/onboarding");
});

test("TISS is the primary institution, with campus cards and campus-labelled hubs", async ({ page }) => {
  await page.goto("/onboarding");
  const radios = main(page).getByRole("radio");
  await expect(radios.first()).toHaveAccessibleName(/^TISS Mumbai/);
  await expect(radios.first()).toBeChecked();
  await next(page).click();

  await expect(stepHeading(page, "Choose your campus")).toBeFocused();
  await expect(page.getByRole("radio", { name: /^New Campus/ })).toHaveAccessibleName(/Malti and Jal A\.D\. Naoroji Campus Annexe/);
  await next(page).click();
  await expect(page.getByText("Choose a campus to continue.")).toBeVisible();
  await page.getByRole("radio", { name: /^New Campus/ }).check();
  await next(page).click();

  // Only the selected campus's hubs, each with campus context.
  await expect(stepHeading(page, "Choose a pickup point")).toBeFocused();
  const hubs = main(page).getByRole("group", { name: "Pickup points at New Campus" }).getByRole("radio");
  await expect(hubs).toHaveCount(4);
  await expect(page.getByRole("radio", { name: /^Main Campus/ })).toHaveCount(0);
  await page.getByRole("radio", { name: /^New Campus · Amphitheatre/ }).check();
  await expect(page.getByRole("radio", { name: /^New Campus · Amphitheatre/ })).toHaveAccessibleName(
    /Proposed pickup point · access details not yet verified/,
  );
  await expect(main(page).getByRole("region", { name: "Your campus and pickup point" })).toContainText(
    "TISS Mumbai · New Campus · Amphitheatre",
  );

  await page.getByRole("button", { name: "Back" }).click();
  await expect(stepHeading(page, "Choose your campus")).toBeFocused();
  await next(page).click();
  await next(page).click();
  await main(page).getByRole("button", { name: "Skip" }).click();
  await expect(page).toHaveURL("/");
  const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  expect(JSON.parse(stored ?? "{}")).toMatchObject({ campusId: "tiss-new", hubId: "tiss-new-amphitheatre", dietary: null });
});

test("saved hub and preferences survive reload", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  await page.reload();
  await expectGate2Preview(page);
  await expect(page.getByRole("main").getByText(/Vegetarian · ₹150 budget/)).toBeVisible();
});

test("editing preferences starts from saved values", async ({ page }) => {
  await completeOnboarding(page, "Gate 2");
  await page.getByRole("link", { name: "Edit preferences" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Campus and preferences" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Gate 2/ })).toBeChecked();
  await next(page).click();
  await expect(page.getByRole("radio", { name: "Vegetarian" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Up to ₹150" })).toBeChecked();

  await page.getByRole("radio", { name: "No preference" }).check();
  await page.getByRole("radio", { name: "No limit" }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("main")).not.toContainText("budget ·");
  await expect(page.getByRole("main").getByRole("link", { name: "Edit preferences" })).toBeVisible();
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

  await expect(page.getByRole("main").getByRole("link", { name: /Pickup at Hostel B Lobby/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No active pools at this hub" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);

  // The switch persists.
  await page.reload();
  await expect(page.getByRole("main").getByRole("link", { name: /Pickup at Hostel B Lobby/ })).toBeVisible();

  await page.getByRole("button", { name: "Switch to Gate 2" }).click();
  await expectGate2Preview(page);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeFocused();
  await expect(page.getByRole("main").getByRole("link", { name: /Pickup at Gate 2/ })).toBeVisible();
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

    await page.getByRole("link", { name: /Set up campus manually/ }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("starts fresh");
    await page.getByRole("radio", { name: /Quad Demo Campus/ }).check();
    await next(page).click();
    await page.getByRole("radio", { name: /^Gate 2/ }).check();
    await next(page).click();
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
  await expect(page.getByRole("main")).not.toContainText("budget ·");
  await expect(page.getByRole("main").getByRole("link", { name: "Edit preferences" })).toBeVisible();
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
