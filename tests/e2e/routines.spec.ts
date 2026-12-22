import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence group "routines, demo" runs the labeled browser simulation
 * (src/lib/client/routines-api.ts). The clock is fixed at Tuesday
 * 22 December 2026, 12:20 IST, so upcoming occurrences are stable.
 */

const TUESDAY_NOON_IST = new Date("2026-12-22T12:20:00+05:30");

async function seed(page: Page) {
  await page.clock.setFixedTime(TUESDAY_NOON_IST);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null }),
    );
  });
}

function main(page: Page) {
  return page.getByRole("main");
}

async function createLunchBreak(page: Page) {
  await main(page).getByRole("button", { name: /^Lunch Break/ }).click();
  const form = main(page).getByRole("region", { name: "New routine: Lunch Break" });
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: "Save routine" }).click();
  await expect(main(page).getByRole("status")).toContainText("Nothing was ordered");
  return main(page).getByRole("article", { name: "Lunch Break" });
}

test.describe("routines, demo", () => {
  test("empty state states that routines never order or pay", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    await expect(main(page).getByRole("heading", { level: 1, name: /Routines/ })).toBeVisible();
    await expect(main(page)).toContainText("Routines never place or pay for an order. We'll remind you; you confirm.");
    await expect(main(page).getByRole("heading", { name: "No routines yet" })).toBeVisible();
    await expect(main(page).getByText("Simulated", { exact: true })).toBeVisible();
    for (const preset of ["Morning Chai", "Lunch Break", "Post-Gym Meals", "Evening Snacks", "Midnight Hunger"]) {
      await expect(main(page).getByRole("button", { name: new RegExp(`^${preset}`) })).toBeVisible();
    }
  });

  test("a preset prefills the form in campus time and saves with reminders off", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    await main(page).getByRole("button", { name: /^Lunch Break/ }).click();
    const form = main(page).getByRole("region", { name: "New routine: Lunch Break" });
    await expect(form.getByLabel("Name")).toHaveValue("Lunch Break");
    // Illustrative preset time from Worker B (PRESET_DEFAULT_TIMES), not an official schedule.
    await expect(form.getByLabel("Time")).toHaveValue("13:00");
    await expect(form).toContainText("Campus time (IST, Asia/Kolkata)");
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
      await expect(form.getByRole("button", { name: day })).toHaveAttribute("aria-pressed", "true");
    }
    await expect(form.getByRole("button", { name: "Saturday" })).toHaveAttribute("aria-pressed", "false");
    await expect(form.getByLabel("Restaurant")).toHaveValue("desi-thali-house");

    await form.getByRole("button", { name: "Save routine" }).click();
    const card = main(page).getByRole("article", { name: "Lunch Break" });
    await expect(card).toContainText("Weekdays");
    await expect(card).toContainText("Active");
    await expect(card.getByRole("checkbox", { name: "Remind me before each pickup time" })).not.toBeChecked();

    const plan = card.getByRole("link", { name: /Plan pickup for .*22 Dec/ });
    await expect(plan).toHaveAttribute("href", /restaurant=desi-thali-house&hub=gate-2&time=13%3A00&date=2026-12-22/);
  });

  test("validates the form inline and keeps edits", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    await main(page).getByRole("button", { name: "Create your own" }).click();
    const form = main(page).getByRole("region", { name: "New routine" });
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
      await form.getByRole("button", { name: day }).click();
    }
    await form.getByRole("button", { name: "Save routine" }).click();
    await expect(form).toContainText("Give this routine a name.");
    await expect(form).toContainText("Choose at least one day.");
    await form.getByLabel("Name").fill("Library snack");
    await form.getByRole("button", { name: "Sunday" }).click();
    await form.getByRole("button", { name: "Save routine" }).click();
    await expect(main(page).getByRole("article", { name: "Library snack" })).toContainText("Sun");
  });

  test("pause, resume, skip and reminders stay separate from the routine", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    const card = await createLunchBreak(page);

    await card.getByRole("button", { name: /^Skip next/ }).click();
    await expect(card.getByText("Skipped", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: /^Undo skip for .*22 Dec/ }).click();
    await expect(card.getByText("Skipped", { exact: true })).toHaveCount(0);
    await card.getByRole("button", { name: /^Skip next/ }).click();
    await expect(card.getByText("Skipped", { exact: true })).toBeVisible();

    await card.getByRole("button", { name: "Pause" }).click();
    await expect(card).toContainText("Paused. Resume to see upcoming days.");
    await card.getByRole("button", { name: "Resume" }).click();
    await expect(card.getByRole("link", { name: /Plan pickup/ }).first()).toBeVisible();

    await card.getByRole("checkbox", { name: "Remind me before each pickup time" }).check();
    await card.getByLabel("How early").selectOption("30");
    await card.getByRole("button", { name: "Save reminder choice" }).click();
    await expect(main(page).getByRole("status")).toContainText("Reminders on, 30 minutes before.");
    await expect(card).toContainText("Active");

    await card.getByRole("checkbox", { name: "Remind me before each pickup time" }).uncheck();
    await card.getByRole("button", { name: "Save reminder choice" }).click();
    await expect(main(page).getByRole("status")).toContainText("Reminders off.");
  });

  test("edits and cancels with confirmation", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    const card = await createLunchBreak(page);

    await card.getByRole("button", { name: "Edit" }).click();
    const form = main(page).getByRole("region", { name: "Edit Lunch Break" });
    await form.getByLabel("Time").fill("13:10");
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect(card).toContainText(/1:10\s?pm IST/i);

    await card.getByRole("button", { name: "Cancel routine" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel this routine?" });
    await dialog.getByRole("button", { name: "Keep routine" }).click();
    await expect(card).toBeVisible();

    await card.getByRole("button", { name: "Cancel routine" }).click();
    await dialog.getByRole("button", { name: "Cancel routine" }).click();
    await expect(main(page).getByRole("heading", { name: "No routines yet" })).toBeVisible();
  });

  test("an occurrence opens Zero-Wait prefilled without reserving", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    const card = await createLunchBreak(page);
    await card.getByRole("link", { name: /Plan pickup/ }).first().click();
    await expect(page).toHaveURL(/\/zero-wait\?restaurant=desi-thali-house/);
    await expect(main(page).getByRole("status").filter({ hasText: "Filled in from your routine" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Reserve this window" })).toBeDisabled();
  });

  test("an opted-in reminder appears once in the in-app inbox and orders nothing", async ({ page }) => {
    await seed(page);
    await page.goto("/routines");
    const card = await createLunchBreak(page);
    await expect(main(page).getByRole("region", { name: /^Reminder inbox/ })).toHaveCount(0);

    // 13:00 lunch, reminder 60 minutes before: due at 12:00, already reached at the fixed 12:20 clock.
    await card.getByRole("checkbox", { name: "Remind me before each pickup time" }).check();
    await card.getByLabel("How early").selectOption("60");
    await card.getByRole("button", { name: "Save reminder choice" }).click();

    const inbox = main(page).getByRole("region", { name: /^Reminder inbox/ });
    await expect(inbox.getByRole("listitem")).toHaveCount(1);
    await expect(inbox).toContainText("Nothing is ordered unless you confirm");
    await expect(inbox).toContainText("1 unread");
    await inbox.getByRole("button", { name: "Mark as read" }).click();
    await expect(inbox.getByRole("button", { name: "Mark as read" })).toHaveCount(0);
    await expect(inbox.getByRole("link", { name: "Plan pickup" })).toHaveAttribute("href", /\/zero-wait\?restaurant=desi-thali-house/);
  });
});
