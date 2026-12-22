import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence groups:
 * - "social, demo" runs the labelled browser simulation (src/lib/client/social-api.ts
 *   demo adapter). Nothing here proves Worker B's routes.
 * - "account, mocked" stubs /api/session for an account role. Social and moderation
 *   routes are stubbed 403 (forbidden or social_disabled) or 503 accounts_unavailable,
 *   which exercises the labelled demo fallback.
 */

const PREFERENCES = { version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };

/** Demo-mode preferences once per tab. Social demo stores start empty and seed themselves. */
async function seed(page: Page, o: { failNextSocialCall?: boolean } = {}) {
  await page.addInitScript(
    ({ prefs, fail }) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("quad:preferences", JSON.stringify(prefs));
      if (fail) localStorage.setItem("quad:demo-social:fail", "once");
    },
    { prefs: PREFERENCES, fail: o.failNextSocialCall ?? false },
  );
}

function main(page: Page) {
  return page.getByRole("main");
}

function meal(page: Page, title: string) {
  return main(page).getByRole("article", { name: title });
}

async function openMeal(page: Page, title: string) {
  await page.goto("/dine-together");
  await meal(page, title).getByRole("link", { name: title }).click();
  await expect(main(page).getByRole("heading", { level: 1, name: title })).toBeVisible();
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("social, demo", () => {
  test("DineTogether lists public meals with host, venue, time and seats", async ({ page }) => {
    await seed(page);
    await page.goto("/dine-together");
    await expect(main(page).getByRole("heading", { level: 1, name: /DineTogether/ })).toBeVisible();
    await expect(main(page).getByText("Simulated").first()).toBeVisible();

    const lunch = meal(page, "Welcome week lunch");
    await expect(lunch).toContainText("College host · Student Affairs Office");
    await expect(lunch).toContainText("Central Dining Hall");
    await expect(lunch).toContainText("Dining hall, North campus");
    await expect(lunch).toContainText("7 seats left");

    await expect(meal(page, "Board games and snacks")).toContainText("Full");
    await expect(meal(page, "Regional thali tasting")).toContainText("Cancelled by host");
    await expect(main(page).getByText("Meals you join will appear here.")).toBeVisible();
    // No room numbers, follower counts or public profiles.
    await expect(main(page)).not.toContainText(/room \d|followers/i);
    await noHorizontalOverflow(page);
  });

  test("join a meal, then leave only after confirming", async ({ page }) => {
    await seed(page);
    await openMeal(page, "Welcome week lunch");
    const join = main(page).getByRole("button", { name: "Join meal" });
    await join.dblclick();
    await expect(main(page).getByRole("heading", { name: "You're going" })).toBeVisible();
    await expect(main(page)).toContainText("6 seats left of 12");

    await page.getByRole("link", { name: "All meals" }).click();
    const mine = main(page).getByRole("region", { name: "Your upcoming meals" });
    await expect(mine.getByRole("article", { name: "Welcome week lunch" })).toContainText("You're going");

    await mine.getByRole("link", { name: "Welcome week lunch" }).click();
    const leave = main(page).getByRole("button", { name: "Leave meal" });
    await leave.click();
    const dialog = page.getByRole("dialog", { name: "Leave this meal?" });
    await dialog.getByRole("button", { name: "Stay" }).click();
    await expect(dialog).toBeHidden();
    await expect(leave).toBeFocused();
    await expect(main(page).getByRole("heading", { name: "You're going" })).toBeVisible();

    await leave.click();
    await dialog.getByRole("button", { name: "Leave meal" }).click();
    await expect(main(page).getByRole("button", { name: "Join meal" })).toBeVisible();
    await expect(main(page)).toContainText("7 seats left of 12");
  });

  test("losing the race for the last seat shows the full state", async ({ page }) => {
    await seed(page);
    await openMeal(page, "Filter coffee between classes");
    await expect(main(page).getByRole("heading", { name: "1 seat left" })).toBeVisible();
    await main(page).getByRole("button", { name: "Join meal" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Someone took the last seat");
    await expect(main(page).getByRole("heading", { name: "This meal is full" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "No seats left" })).toBeDisabled();
  });

  test("cancelled meals can't be joined", async ({ page }) => {
    await seed(page);
    await openMeal(page, "Regional thali tasting");
    await expect(main(page).getByRole("heading", { name: "Cancelled by host" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Join meal" })).toHaveCount(0);
  });

  test("Open Seat shows First L. only, and blocked people disappear until unblocked", async ({ page }) => {
    await seed(page);
    await openMeal(page, "Welcome week lunch");
    const attendees = main(page).getByRole("list", { name: "Open Seat attendees" });
    await expect(attendees.getByRole("listitem")).toHaveCount(2);
    await expect(attendees).toContainText("Aarav S.");
    await expect(main(page)).toContainText("You're not shown on Open Seat.");

    await attendees.getByRole("button", { name: "Block Aarav S." }).click();
    const dialog = page.getByRole("dialog", { name: "Block Aarav S.?" });
    await dialog.getByRole("button", { name: "Block" }).click();
    await expect(dialog).toBeHidden();
    await expect(attendees.getByRole("listitem")).toHaveCount(1);
    await expect(attendees).not.toContainText("Aarav S.");

    await page.goto("/settings/social");
    const blocked = main(page).getByRole("list", { name: "Blocked people" });
    await expect(blocked).toContainText("Aarav S.");
    await blocked.getByRole("button", { name: "Unblock Aarav S." }).click();
    await page.getByRole("dialog", { name: "Unblock Aarav S.?" }).getByRole("button", { name: "Unblock" }).click();
    await expect(main(page).getByText("You haven't blocked anyone.")).toBeVisible();

    await openMeal(page, "Welcome week lunch");
    await expect(main(page).getByRole("list", { name: "Open Seat attendees" })).toContainText("Aarav S.");
  });

  test("report a meal: category required, then a private confirmation", async ({ page }) => {
    await seed(page);
    await openMeal(page, "Dosa study break");
    const opener = main(page).getByRole("button", { name: "Report this meal" });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Report Dosa study break" });
    await dialog.getByRole("button", { name: "Send report" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Choose what's wrong.");

    await dialog.getByRole("radio", { name: /Spam or scam/ }).check();
    await dialog.getByRole("textbox", { name: /What happened/ }).fill("Asked everyone to pay a deposit first.");
    await dialog.getByRole("button", { name: "Send report" }).click();
    // The dialog is now labelled by its confirmation heading.
    const sent = page.getByRole("dialog", { name: "Report sent" });
    await expect(sent).toContainText("Reports are private.");
    await sent.getByRole("button", { name: "Done" }).click();
    await expect(sent).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("report an Open Seat attendee and block them from the confirmation", async ({ page }) => {
    await seed(page);
    await openMeal(page, "Welcome week lunch");
    await main(page).getByRole("button", { name: "Report Meera K." }).click();
    const dialog = page.getByRole("dialog", { name: "Report Meera K." });
    await dialog.getByRole("radio", { name: /Harassment/ }).check();
    await dialog.getByRole("button", { name: "Send report" }).click();
    const sent = page.getByRole("dialog", { name: "Report sent" });
    await expect(sent).toContainText("Meera K. won't be told who reported.");
    await sent.getByRole("button", { name: "Block Meera K." }).click();
    await page.getByRole("dialog", { name: "Block Meera K.?" }).getByRole("button", { name: "Block" }).click();
    await expect(main(page).getByRole("list", { name: "Open Seat attendees" })).not.toContainText("Meera K.");
  });

  test("Open Seat visibility is off by default and needs discoverability first", async ({ page }) => {
    await seed(page);
    await page.goto("/settings/social");
    const discoverable = main(page).getByRole("switch", { name: "Let other students see me" });
    const openSeat = main(page).getByRole("switch", { name: "Show me on Open Seat" });
    await expect(discoverable).not.toBeChecked();
    await expect(openSeat).not.toBeChecked();
    await expect(openSeat).toBeDisabled();

    await discoverable.check();
    await expect(main(page).getByText("Saved")).toBeVisible();
    await openSeat.check();
    await expect(openSeat).toBeChecked();
    // Wait for this switch's own save before leaving the page.
    await expect(main(page).getByRole("listitem").filter({ hasText: "Show me on Open Seat" }).getByText("Saved")).toBeVisible();

    await openMeal(page, "Welcome week lunch");
    await expect(main(page)).toContainText("You appear here as your first name and initial when you join.");

    // Withdrawing discoverability withdraws Open Seat too.
    await page.goto("/settings/social");
    await discoverable.uncheck();
    await expect(openSeat).not.toBeChecked();
    await expect(openSeat).toBeDisabled();
  });

  test("turning social off hides DineTogether and Circles but not ordering", async ({ page }) => {
    await seed(page);
    await page.goto("/settings/social");
    await main(page).getByRole("switch", { name: "Use DineTogether and Food Circles" }).uncheck();
    await expect(main(page).getByText("Saved")).toBeVisible();

    await page.goto("/dine-together");
    await expect(main(page).getByRole("heading", { name: "Social features are off" })).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Open social settings" })).toHaveAttribute("href", "/settings/social");
    await expect(main(page).getByRole("article")).toHaveCount(0);

    await page.goto("/circles");
    await expect(main(page).getByRole("heading", { name: "Social features are off" })).toBeVisible();

    await page.goto("/explore");
    await expect(main(page).getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
    await page.goto("/pools");
    await expect(main(page).getByRole("heading", { level: 1, name: /Pools/ })).toBeVisible();
  });

  test("discovery stays hidden when safety settings fail to load, then recovers", async ({ page }) => {
    await seed(page, { failNextSocialCall: true });
    await page.goto("/dine-together");
    await expect(main(page).getByRole("heading", { name: "Couldn't load your safety settings" })).toBeVisible();
    await expect(main(page).getByRole("article")).toHaveCount(0);
    await main(page).getByRole("button", { name: "Try again" }).click();
    await expect(meal(page, "Welcome week lunch")).toBeVisible();
  });

  test("Food Circles: suppressed small counts, join, leave and hide", async ({ page }) => {
    await seed(page);
    await page.goto("/circles");
    await expect(main(page).getByRole("heading", { level: 1, name: /Food Circles/ })).toBeVisible();
    const discover = main(page).getByRole("list", { name: "Discover circles" });
    for (const name of ["Night Owls", "Budget Eats", "Vegetarian Club", "Gym Community", "Exam Week Crew", "Coding Club"]) {
      await expect(discover.getByRole("article", { name })).toBeVisible();
    }
    await expect(discover.getByRole("article", { name: "Vegetarian Club" })).toContainText("Fewer than 3 members");
    await expect(discover.getByRole("article", { name: "Budget Eats" })).toContainText("67 members");

    await discover.getByRole("button", { name: "Hide Coding Club" }).click();
    await expect(discover.getByRole("article", { name: "Coding Club" })).toHaveCount(0);
    await main(page).getByRole("button", { name: "Show Coding Club again" }).click();
    await expect(discover.getByRole("article", { name: "Coding Club" })).toBeVisible();

    await discover.getByRole("link", { name: "Night Owls" }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: /Night Owls/ })).toBeVisible();
    await expect(main(page).getByRole("link", { name: /Night Owl Rolls/ })).toHaveAttribute("href", "/restaurant/night-owl-rolls");
    await expect(main(page).getByRole("link", { name: /Board games and snacks/ })).toBeVisible();
    await expect(main(page).getByRole("link", { name: /Late-night pools/ })).toHaveAttribute("href", "/pools");

    await main(page).getByRole("button", { name: "Join circle" }).click();
    await expect(main(page).getByRole("heading", { name: "You're a member" })).toBeVisible();
    await main(page).getByRole("button", { name: "Leave circle" }).click();
    await page.getByRole("dialog", { name: "Leave Night Owls?" }).getByRole("button", { name: "Leave circle" }).click();
    await expect(main(page).getByRole("button", { name: "Join circle" })).toBeVisible();

    await main(page).getByRole("button", { name: "Report this circle" }).click();
    await expect(page.getByRole("dialog", { name: "Report Night Owls" })).toBeVisible();
    await noHorizontalOverflow(page);
  });

  test("a meal from another hub isn't shown", async ({ page }) => {
    await seed(page);
    await page.goto("/dine-together/hostel-b--welcome-lunch");
    await expect(main(page).getByRole("heading", { level: 1, name: "This meal isn't available" })).toBeVisible();
  });

  test("moderation is refused in demo mode", async ({ page }) => {
    await seed(page);
    await page.goto("/moderation");
    await expect(main(page).getByRole("heading", { level: 1, name: "Moderator access only" })).toBeVisible();
    await expect(main(page).getByRole("table")).toHaveCount(0);
  });
});

const ACCOUNT_PREFERENCES = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null };

async function mockAccount(page: Page, role: "student" | "moderator" | "admin") {
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { mode: "account", signedIn: true, userId: `user-${role}`, role, roles: [role], scope: null, preferences: ACCOUNT_PREFERENCES },
    }),
  );
  await page.route("**/api/cart*", (route) =>
    route.fulfill({ json: { hubId: "gate-2", restaurantId: null, lines: [], version: 0, quote: null } }),
  );
  await page.route("**/api/pulse*", (route) => route.fulfill({ json: { events: [] } }));
  await page.route("**/api/pools?*", (route) => route.fulfill({ json: { pools: [], serverTime: new Date().toISOString() } }));
}

const ACCOUNTS_UNAVAILABLE = { status: 503, json: { error: { code: "accounts_unavailable", message: "Accounts aren't available." } } };

test.describe("account, mocked", () => {
  test("403 social_disabled shows the off panel and ordering still works (mocked)", async ({ page }) => {
    await mockAccount(page, "student");
    await page.route("**/api/social/**", (route) =>
      route.fulfill({ status: 403, json: { error: { code: "social_disabled", message: "Social features are off." } } }),
    );
    await page.goto("/dine-together");
    await expect(main(page).getByRole("heading", { name: "Social features are off" })).toBeVisible();
    await expect(main(page)).toContainText("isn't available at your campus");
    await expect(main(page).getByRole("article")).toHaveCount(0);
    await page.goto("/circles");
    await expect(main(page).getByRole("heading", { name: "Social features are off" })).toBeVisible();
    await page.goto("/explore");
    await expect(main(page).getByRole("heading", { level: 1, name: "Explore" })).toBeVisible();
  });

  test("a student sees the 403 panel (mocked session)", async ({ page }) => {
    await mockAccount(page, "student");
    await page.goto("/moderation");
    await expect(main(page).getByRole("heading", { level: 1, name: "Moderator access only" })).toBeVisible();
  });

  test("an admin is refused when the server says 403 (mocked)", async ({ page }) => {
    await mockAccount(page, "admin");
    await page.route("**/api/moderation/reports*", (route) =>
      route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Moderators only." } } }),
    );
    await page.goto("/moderation");
    await expect(main(page).getByRole("heading", { name: "Moderator access only" })).toBeVisible();
  });

  test("an admin filters, pages and resolves a report with an audit entry (mocked session, simulated store)", async ({ page }) => {
    await mockAccount(page, "admin");
    // 503 accounts_unavailable falls back to the labelled demo store.
    await page.route("**/api/moderation/**", (route) => route.fulfill(ACCOUNTS_UNAVAILABLE));
    await page.goto("/moderation");
    await expect(main(page).getByRole("heading", { level: 1, name: /Safety reports/ })).toBeVisible();
    await expect(main(page).getByText("Simulated")).toBeVisible();

    const table = main(page).getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(15); // header + 14 open reports
    await main(page).getByRole("combobox", { name: "Status" }).selectOption("all");
    await expect(main(page).getByText("1–20 of 24")).toBeVisible();
    await main(page).getByRole("button", { name: "Next" }).click();
    await expect(main(page).getByText("21–24 of 24")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Next" })).toBeDisabled();

    await main(page).getByRole("combobox", { name: "Status" }).selectOption("open");
    await table.getByRole("link", { name: /Review/ }).first().click();
    await expect(main(page).getByRole("heading", { level: 1, name: /Review report/ })).toBeVisible();
    await expect(main(page).getByText("Confidential details")).toBeVisible();

    await main(page).getByRole("radio", { name: "Resolved" }).check();
    await main(page).getByRole("button", { name: "Save change" }).click();
    await expect(main(page).getByText("Add a resolution note before resolving.")).toBeVisible();
    await main(page).getByRole("textbox", { name: /Resolution note/ }).fill("Event removed and host warned.");
    await main(page).getByRole("button", { name: "Save change" }).click();
    await expect(main(page).getByText("Saved and added to the audit history.")).toBeVisible();
    const audit = main(page).getByRole("region", { name: "Audit history" });
    await expect(audit).toContainText("Open → Resolved");
    await expect(audit).toContainText("Event removed and host warned.");
  });

  test("a moderator hides a reported meal after confirming, and it's audited (mocked session, simulated store)", async ({ page }) => {
    await mockAccount(page, "moderator");
    await page.route("**/api/moderation/**", (route) => route.fulfill(ACCOUNTS_UNAVAILABLE));
    await page.goto("/moderation");
    // Newest open report is about a meal.
    await main(page).getByRole("table").getByRole("link", { name: /Review/ }).first().click();
    const action = main(page).getByRole("region", { name: "Moderator action" });
    await action.getByRole("button", { name: "Hide this meal" }).click();
    await expect(action).toContainText("Add a reason.");
    await action.getByRole("textbox", { name: "Reason for action" }).fill("Asked attendees for a deposit.");
    await action.getByRole("button", { name: "Hide this meal" }).click();
    const dialog = page.getByRole("dialog", { name: "Hide this meal?" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await action.getByRole("button", { name: "Hide this meal" }).click();
    await dialog.getByRole("button", { name: "Hide this meal" }).click();
    await expect(dialog).toBeHidden();
    const audit = main(page).getByRole("region", { name: "Audit history" });
    await expect(audit).toContainText("Action taken");
    await expect(audit).toContainText("Meal hidden: Asked attendees for a deposit.");
  });
});
