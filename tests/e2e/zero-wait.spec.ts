import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence group "zero-wait, demo" runs the labeled browser simulation
 * (src/lib/client/zero-wait-api.ts). Worker B's endpoints don't exist yet, so
 * none of this is evidence of server-side capacity checks.
 *
 * The clock is fixed at 12:20 IST so the seeded lunch-hour cases are stable:
 * 12:40 expired, 13:00 nearly full, 13:10 full, 13:20 last place (contended),
 * 13:30 delayed after booking.
 */

const NOON_TWENTY_IST = new Date("2026-12-22T12:20:00+05:30");

async function seed(page: Page, o: { cart?: boolean; failNextReserve?: boolean } = {}) {
  await page.clock.setFixedTime(NOON_TWENTY_IST);
  await page.addInitScript((opts) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null }),
    );
    if (opts.cart) {
      localStorage.setItem(
        "quad:demo-cart:gate-2",
        JSON.stringify({ v: 1, version: 1, restaurantId: "midnight-biryani", lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] }),
      );
    }
    if (opts.failNextReserve) {
      localStorage.setItem(
        "quad:demo-zero-wait:demo",
        JSON.stringify({ v: 1, booked: {}, contended: [], reservations: [], requests: {}, failNext: "reserve" }),
      );
    }
  }, o);
}

function main(page: Page) {
  return page.getByRole("main");
}

/** Matches "1:00 pm–1:10 pm" whatever space or case the browser's ICU uses. */
function windowName(from: string, to: string) {
  const part = (t: string) => t.replace(/ /g, "\\s?");
  return new RegExp(`^${part(from)}\\s?–\\s?${part(to)}`, "i");
}

function slot(page: Page, from: string, to: string) {
  return main(page).getByRole("radio", { name: windowName(from, to) });
}

async function reserve(page: Page) {
  await main(page).getByRole("button", { name: "Reserve this window" }).click();
  const dialog = page.getByRole("dialog", { name: "Reserve this window?" });
  await expect(dialog).toContainText("estimate");
  await dialog.getByRole("button", { name: "Reserve this window" }).click();
}

test.describe("zero-wait, demo", () => {
  test("shows the break beside labeled, simulated capacity", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await expect(main(page).getByRole("heading", { level: 1, name: /Zero-Wait/ })).toBeVisible();
    await expect(main(page).getByText("Simulated capacity")).toBeVisible();
    await expect(main(page).getByRole("radio", { name: /Lunch break/ })).toBeChecked();
    await expect(main(page).getByRole("radio", { name: /Gate 2/ })).toBeChecked();

    await expect(slot(page, "12:40 pm", "12:50 pm")).toBeDisabled();
    await expect(slot(page, "12:40 pm", "12:50 pm")).toHaveAccessibleName(/Expired$/);
    await expect(slot(page, "1:00 pm", "1:10 pm")).toHaveAccessibleName(/Few left$/);
    await expect(slot(page, "1:10 pm", "1:20 pm")).toBeDisabled();
    await expect(slot(page, "1:10 pm", "1:20 pm")).toHaveAccessibleName(/Full$/);
  });

  test("reserves from the cart with confirmation, then cancels and releases the window", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await expect(main(page).getByText("Started from your cart.", { exact: false })).toBeVisible();
    await slot(page, "1:00 pm", "1:10 pm").check();
    await reserve(page);

    await expect(page).toHaveURL(/\/zero-wait\/zw-/);
    await expect(main(page).getByRole("heading", { level: 1, name: "Window reserved" })).toBeVisible();
    await expect(main(page).getByText("Simulated reservation", { exact: true })).toBeVisible();
    await expect(main(page)).toContainText("Gate 2");
    await expect(main(page)).toContainText("Spicy Paneer Rice Bowl");

    await main(page).getByRole("button", { name: "Cancel reservation" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel this reservation?" });
    await expect(dialog).toContainText("released");
    await dialog.getByRole("button", { name: "Keep reservation" }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Window reserved" })).toBeVisible();

    await main(page).getByRole("button", { name: "Cancel reservation" }).click();
    await page.getByRole("dialog", { name: "Cancel this reservation?" }).getByRole("button", { name: "Cancel reservation" }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Cancelled" })).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Plan another pickup" })).toBeVisible();
  });

  test("last-place contention returns a conflict and offers nearby windows without booking", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await slot(page, "1:20 pm", "1:30 pm").check();
    await reserve(page);

    const alert = main(page).getByRole("alert").filter({ hasText: "Another student took the last place" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Nothing was reserved");
    await expect(slot(page, "1:20 pm", "1:30 pm")).toBeDisabled();
    await expect(page).toHaveURL(/\/zero-wait$/);

    const alternatives = alert.getByRole("list", { name: "Nearby windows" }).getByRole("button");
    await expect(alternatives.first()).toBeVisible();
    await alternatives.first().click();
    await expect(alert).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Reserve this window" })).toBeEnabled();
  });

  test("a delay shows the revised estimate and waits for the student's answer", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await slot(page, "1:30 pm", "1:40 pm").check();
    await reserve(page);

    await expect(main(page).getByRole("heading", { level: 1, name: "Running late" })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: "Running about 15 minutes late" })).toBeVisible();
    await expect(main(page)).toContainText("Revised estimate");
    await expect(main(page).getByRole("button", { name: /^Move to / })).toBeVisible();

    await main(page).getByRole("button", { name: "Keep my window" }).click();
    await expect(main(page)).toContainText("You kept your original window");
    await expect(main(page).getByRole("button", { name: /^Move to / })).toHaveCount(0);
    await expect(main(page).getByText("Gate 2", { exact: true })).toBeVisible();
  });

  test("accepting a proposed window moves the reservation only after consent", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await slot(page, "1:30 pm", "1:40 pm").check();
    await reserve(page);
    await main(page).getByRole("button", { name: /^Move to / }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Window reserved" })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: /Running about/ })).toHaveCount(0);
  });

  test("a lost response can be retried without booking twice", async ({ page }) => {
    await seed(page, { cart: true, failNextReserve: true });
    await page.goto("/zero-wait");
    await slot(page, "1:00 pm", "1:10 pm").check();
    await reserve(page);
    await expect(main(page).getByRole("alert")).toContainText("it won't be booked twice");

    await reserve(page);
    await expect(page).toHaveURL(/\/zero-wait\/zw-/);
    await page.goto("/zero-wait");
    const upcoming = main(page).getByRole("region", { name: "Your scheduled pickups" });
    await expect(upcoming.getByRole("link")).toHaveCount(1);
  });

  test("an unavailable restaurant and an unserved hub explain how to recover", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await main(page).getByLabel("Restaurant").selectOption("sweet-tooth");
    await expect(main(page).getByRole("heading", { name: "Not taking scheduled orders" })).toBeVisible();

    await main(page).getByLabel("Restaurant").selectOption("midnight-biryani");
    await main(page).getByRole("radio", { name: /Hostel B Lobby/ }).check();
    await expect(main(page).getByRole("heading", { name: "Not delivered to Hostel B Lobby" })).toBeVisible();
    // The hub only changes when the student chooses it.
    await expect(main(page).getByRole("radio", { name: /Hostel B Lobby/ })).toBeChecked();
    await main(page).getByRole("button", { name: "Pick up at Gate 2" }).click();
    await expect(main(page).getByRole("radio", { name: /Gate 2/ })).toBeChecked();
    await expect(slot(page, "1:00 pm", "1:10 pm")).toBeEnabled();
  });

  test("routine links prefill visibly and reserve nothing on their own", async ({ page }) => {
    await seed(page);
    await page.goto("/zero-wait?restaurant=desi-thali-house&hub=gate-2&time=12:50&date=2026-12-23");
    await expect(main(page).getByRole("status").filter({ hasText: "Filled in from your routine" })).toContainText(
      "Nothing is reserved until you confirm",
    );
    await expect(main(page).getByLabel("Restaurant")).toHaveValue("desi-thali-house");
    await expect(main(page).getByRole("radio", { name: "Tomorrow" })).toBeChecked();
    await expect(main(page).getByRole("button", { name: "Reserve this window" })).toBeDisabled();
    await expect(main(page).getByRole("region", { name: "Your scheduled pickups" })).toHaveCount(0);
  });

  test("the pickup code appears for the owner once the order is ready, hidden until asked", async ({ page }) => {
    await seed(page, { cart: true });
    await page.goto("/zero-wait");
    await slot(page, "1:00 pm", "1:10 pm").check();
    await reserve(page);
    await expect(main(page).getByRole("heading", { level: 1, name: "Window reserved" })).toBeVisible();
    await expect(main(page).getByText("Pickup code")).toHaveCount(0);

    // Estimated arrival for the 1:00 pm window starts at 12:56.
    await page.clock.setFixedTime(new Date("2026-12-22T12:58:00+05:30"));
    await page.reload();
    await expect(main(page).getByRole("heading", { level: 1, name: "Estimated at the hub" })).toBeVisible();
    await expect(main(page).getByText("••••")).toBeVisible();
    await main(page).getByRole("button", { name: "Show code" }).click();
    await expect(main(page).getByText(/^\d{4}$/)).toBeVisible();
  });
});
