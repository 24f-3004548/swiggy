import { expect, test, type Page } from "@playwright/test";

/**
 * Evidence group "operations, demo" runs the labelled browser simulation of
 * Worker B's ops contract (src/lib/client/ops-api.ts demo adapter). In demo
 * mode the real routes return 503 accounts_unavailable. It is not evidence
 * that Worker B's /api/admin, /api/staff, /api/vendor or /api/ambassador routes
 * exist or enforce roles; server-side role isolation needs its own integration run.
 */

function main(page: Page) {
  return page.getByRole("main");
}

async function seed(page: Page, chaos?: { fail?: number; conflict?: number }) {
  await page.addInitScript((c) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: null, budgetPaise: null }),
    );
    if (c) localStorage.setItem("quad:ops-demo-chaos", JSON.stringify(c));
  }, chaos ?? null);
}

async function setDemoRole(page: Page, label: string) {
  await main(page).getByLabel("Demo role").selectOption({ label });
}

function bag(page: Page, ref: string) {
  return main(page).getByRole("article", { name: `Bag ${ref}` });
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("operations, demo: hub staff", () => {
  test("wrong code shows attempts left, the right code verifies and collection completes", async ({ page }) => {
    await seed(page);
    await page.goto("/staff");
    await expect(main(page).getByRole("heading", { level: 1, name: "Hub pickup" })).toBeVisible();
    await expect(main(page).getByText("Simulated", { exact: true })).toBeVisible();
    await expect(main(page).getByLabel("Your hub")).toHaveValue("gate-2");
    await expect(main(page).getByRole("tab", { name: /Ready/ })).toHaveAttribute("aria-selected", "true");

    const card = bag(page, "Q-101");
    // Codes are never listed on the staff screen.
    await expect(main(page)).not.toContainText("4821");

    const code = card.getByLabel("Pickup code for Q-101");
    await expect(code).toHaveAttribute("inputmode", "numeric");
    await code.fill("0000");
    await card.getByRole("button", { name: "Verify" }).click();
    await expect(card.getByRole("alert")).toHaveText("Wrong code. 2 attempts left before this bag locks.");

    await code.fill("4821");
    await card.getByRole("button", { name: "Verify" }).click();
    await expect(card.getByText("Code verified")).toBeVisible();
    await card.getByRole("button", { name: "Mark collected" }).click();
    const dialog = page.getByRole("dialog", { name: "Mark Q-101 collected?" });
    await dialog.getByRole("button", { name: "Mark collected" }).click();
    await expect(dialog).toBeHidden();
    await expect(bag(page, "Q-101")).toHaveCount(0);
    await main(page).getByText(/^Collected \(\d+\)$/).click();
    await expect(main(page).getByRole("listitem").filter({ hasText: "Q-101" })).toContainText("Collected");
  });

  test("alternate pickup is labelled and the demo handoff is clearly marked", async ({ page }) => {
    await seed(page);
    await page.goto("/staff");
    const card = bag(page, "Q-102");
    await expect(card).toContainText("Alternate pickup · moved from Hostel B Lobby");
    await card.getByText("What the simulated student says").click();
    await expect(card).toContainText("Demo handoff");
    await expect(card).toContainText("7350");
  });

  test("the last wrong code locks a bag and recovery needs an ID check and a reason", async ({ page }) => {
    await seed(page);
    await page.goto("/staff");
    const card = bag(page, "Q-103");
    await card.getByLabel("Pickup code for Q-103").fill("1111");
    await card.getByRole("button", { name: "Verify" }).click();
    await expect(card).toContainText("Locked after 3 wrong codes");

    await card.getByRole("button", { name: "Recover with ID check" }).click();
    const dialog = page.getByRole("dialog", { name: "Recover Q-103" });
    await dialog.getByRole("button", { name: "Unlock bag" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Confirm you checked the student's college ID.");
    await dialog.getByLabel("I checked the student's college ID and it matches this order.").check();
    await dialog.getByLabel("Reason").fill("short");
    await dialog.getByRole("button", { name: "Unlock bag" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Give a reason of at least 10 characters.");
    await dialog.getByLabel("Reason").fill("Student mistyped an old code");
    await dialog.getByRole("button", { name: "Unlock bag" }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toContainText("3 of 3 attempts left.");
    await expect(card.getByRole("button", { name: "Recover with ID check" })).toHaveCount(0);
  });

  test("incoming bags are listed without a verify form", async ({ page }) => {
    await seed(page);
    await page.goto("/staff");
    await main(page).getByRole("tab", { name: /Incoming/ }).click();
    const panel = main(page).getByRole("tabpanel");
    await expect(panel).toContainText("Q-105");
    await expect(panel).toContainText("(estimate)");
    await expect(panel.getByRole("button", { name: "Verify" })).toHaveCount(0);
  });

  test("other roles get an access panel, not staff controls", async ({ page }) => {
    await seed(page);
    await page.goto("/staff");
    await expect(bag(page, "Q-101")).toBeVisible();
    await setDemoRole(page, "Restaurant vendor");
    await expect(main(page).getByRole("heading", { name: "You don't have access to this tool" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Verify" })).toHaveCount(0);
  });

  test("an expired code needs staff recovery, which issues a new code", async ({ page }) => {
    await seed(page);
    await page.goto("/staff");
    const card = bag(page, "Q-107");
    await expect(card).toContainText("Zero-Wait reservation");
    await expect(card).toContainText("Step-free handoff requested");
    await card.getByLabel("Pickup code for Q-107").fill("6631");
    await card.getByRole("button", { name: "Verify" }).click();
    await expect(card).toContainText("This pickup code has expired");
    await card.getByRole("button", { name: "Recover with ID check" }).click();
    const dialog = page.getByRole("dialog", { name: "Recover Q-107" });
    await dialog.getByLabel("I checked the student's college ID and it matches this order.").check();
    await dialog.getByLabel("Reason").fill("Code expired overnight, ID checked");
    await dialog.getByRole("button", { name: "Unlock bag" }).click();
    await expect(dialog).toBeHidden();
    await expect(card.getByLabel("Pickup code for Q-107")).toBeVisible();
    await expect(card).not.toContainText("This pickup code has expired");
  });

  test("fits a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page);
    await page.goto("/staff");
    await expect(bag(page, "Q-101")).toBeVisible();
    await noHorizontalOverflow(page);
  });
});

test.describe("operations, demo: vendor", () => {
  test("menu availability toggles and the queue advances", async ({ page }) => {
    await seed(page);
    await page.goto("/vendor");
    await expect(main(page).getByRole("heading", { level: 1, name: "Vendor dashboard" })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: "Midnight Biryani" })).toBeVisible();

    const toggle = main(page).getByRole("switch", { name: "Veg Dum Biryani" });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(main(page).getByRole("list", { name: "Alerts" })).toContainText("marked unavailable");

    const batch = main(page).getByRole("article", { name: "Batch B-12" });
    await batch.getByRole("button", { name: "Accept batch" }).click();
    await expect(batch).toContainText("Accepted");
    await expect(batch.getByRole("button", { name: "Start preparing" })).toBeVisible();

    await expect(main(page).getByText("Estimate", { exact: true })).toBeVisible();
    await expect(main(page)).toContainText("Fewer than 3");
    await expect(main(page)).not.toContainText(/pickup code:|UPI|card ending/i);
  });

  test("a vendor with several restaurants can switch between them", async ({ page }) => {
    await seed(page);
    await page.goto("/vendor");
    await expect(main(page).getByRole("heading", { name: "Midnight Biryani" })).toBeVisible();
    await main(page).getByLabel("Restaurant", { exact: true }).selectOption({ label: "Campus Dosa Co." });
    await expect(main(page).getByRole("heading", { name: "Campus Dosa Co." })).toBeVisible();
    await expect(main(page).getByRole("article", { name: "Batch D-04" })).toContainText("Zero-Wait");
    await expect(main(page).getByRole("article", { name: "Batch B-12" })).toHaveCount(0);
  });

  test("an unavailable item triggers a requote and holds dispatch", async ({ page }) => {
    await seed(page);
    await page.goto("/vendor");
    const batch = main(page).getByRole("article", { name: "Batch B-11" });
    await batch.getByRole("button", { name: /^Mark .* unavailable in batch B-11$/ }).first().click();
    const dialog = page.getByRole("dialog", { name: /unavailable\?$/ });
    await expect(dialog).toContainText("Students will be asked to re-confirm");
    await dialog.getByRole("button", { name: "Mark unavailable" }).click();
    await expect(dialog).toBeHidden();
    await expect(batch).toContainText("Students will be asked to re-confirm. Hold dispatch until they respond.");
    await expect(batch.getByRole("button", { name: "Ready for dispatch" })).toBeDisabled();
  });
});

test.describe("operations, demo: campus admin", () => {
  test("edits a hub with confirmation, then shows change history and the audit entry", async ({ page }) => {
    await seed(page);
    await page.goto("/admin/hubs");
    await expect(main(page).getByRole("heading", { level: 1, name: "Pickup hubs" })).toBeVisible();
    await main(page).getByLabel("Search hubs").fill("hostel");
    await expect(main(page).getByRole("status").filter({ hasText: "Showing 1–1 of 1" })).toBeVisible();

    await main(page).getByRole("button", { name: "Edit Hostel B Lobby" }).click();
    const edit = page.getByRole("dialog", { name: "Edit Hostel B Lobby" });
    await edit.getByLabel("Status").selectOption("paused");
    await edit.getByRole("button", { name: "Save changes" }).click();
    const confirm = page.getByRole("dialog", { name: "Pause Hostel B Lobby?" });
    await confirm.getByRole("button", { name: "Pause hub" }).click();
    await expect(main(page).getByText("Saved Hostel B Lobby.")).toBeVisible();
    await expect(main(page).getByRole("row", { name: /Hostel B Lobby/ })).toContainText("Paused");

    await main(page).getByRole("button", { name: "Edit Hostel B Lobby" }).click();
    await page.getByRole("dialog", { name: "Edit Hostel B Lobby" }).getByText("Change history").click();
    await expect(page.getByRole("dialog", { name: "Edit Hostel B Lobby" })).toContainText("status: open → paused");
    await page.getByRole("dialog", { name: "Edit Hostel B Lobby" }).getByRole("button", { name: "Cancel" }).click();

    await main(page).getByRole("navigation", { name: "Admin operations" }).getByRole("link", { name: "Audit log" }).click();
    await expect(main(page).getByRole("heading", { level: 1, name: "Audit log" })).toBeVisible();
    const row = main(page).getByRole("row").filter({ hasText: "hostel-b" });
    await expect(row).toContainText("Campus admin");
    await expect(row).toContainText("status: open → paused");
  });

  test("a stale edit keeps the change and offers the latest version", async ({ page }) => {
    await seed(page, { conflict: 1 });
    await page.goto("/admin/restaurants");
    await main(page).getByRole("button", { name: "Edit Campus Dosa Co." }).click();
    const edit = page.getByRole("dialog", { name: "Edit Campus Dosa Co." });
    await edit.getByLabel("Typical preparation minutes").fill("18");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(edit.getByRole("alert")).toContainText("This changed since you opened it. Review the latest.");
    await edit.getByRole("button", { name: "Review the latest" }).click();
    await expect(edit.getByLabel("Typical preparation minutes")).toHaveValue("18");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(main(page).getByText("Saved Campus Dosa Co.")).toBeVisible();
  });

  test("bulk changes need confirmation", async ({ page }) => {
    await seed(page);
    await page.goto("/admin/flags");
    await main(page).getByLabel("Select zero_wait").check();
    await main(page).getByLabel("Select pulse").check();
    await main(page).getByRole("button", { name: "Turn off selected" }).click();
    const confirm = page.getByRole("dialog", { name: "Turn off these flags?" });
    await expect(confirm).toContainText("2 features");
    await confirm.getByRole("button", { name: "Turn off selected" }).click();
    await expect(main(page).getByText("2 flags updated.")).toBeVisible();
    await main(page).getByLabel("Status").selectOption("on");
    await expect(main(page).getByRole("row", { name: /zero_wait/ })).toHaveCount(0);
  });

  test("reports a capacity delay with a reason", async ({ page }) => {
    await seed(page);
    await page.goto("/admin/capacity");
    await main(page).getByRole("button", { name: "Report delay for 12:30–12:45 Midnight Biryani at Gate 2" }).click();
    const dialog = page.getByRole("dialog", { name: "Report a delay for 12:30–12:45" });
    await dialog.getByLabel("Delay in minutes").fill("20");
    await dialog.getByRole("button", { name: "Report delay" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Give a short reason students will see.");
    await dialog.getByLabel("Reason students will see").fill("Gas supply interrupted");
    await dialog.getByRole("button", { name: "Report delay" }).click();
    await expect(dialog).toBeHidden();
    const row = main(page).getByRole("row", { name: /12:30–12:45 Midnight Biryani/ });
    await expect(row).toContainText("Delayed");
    await expect(row).toContainText("+20 min");
  });

  test("a failed load offers retry", async ({ page }) => {
    await seed(page, { fail: 1 });
    await page.goto("/admin/campuses");
    await expect(main(page).getByRole("heading", { name: "Couldn't load campuses" })).toBeVisible();
    await main(page).getByRole("button", { name: "Try again" }).click();
    await expect(main(page).getByRole("row", { name: /Quad Demo Campus/ })).toBeVisible();
  });

  test("the dashboard links to operations", async ({ page }) => {
    await seed(page);
    await page.goto("/admin");
    const ops = main(page).getByRole("navigation", { name: "Operations" });
    await ops.getByRole("link", { name: "Fee rules" }).click();
    await expect(page).toHaveURL(/\/admin\/fees$/);
    await expect(main(page).getByRole("heading", { level: 1, name: "Fee rules" })).toBeVisible();
  });
});

test.describe("operations, demo: ambassador", () => {
  test("checklist, feedback and escalation without admin controls; escalations reach admins", async ({ page }) => {
    await seed(page);
    await page.goto("/ambassador");
    await expect(main(page).getByRole("heading", { level: 1, name: "Ambassador tools" })).toBeVisible();
    await expect(main(page)).toContainText("Quad Demo Campus");

    await main(page).getByLabel(/Place hub signage/).check();
    await expect(main(page).getByText("2 of 4 done")).toBeVisible();

    await main(page).getByRole("radio", { name: "4 out of 5" }).check({ force: true });
    await main(page).getByRole("button", { name: "Send feedback" }).click();
    await expect(main(page).getByText(/Feedback for Gate 2 sent/)).toBeVisible();

    await main(page).getByLabel("What's happening").fill("Hub shelf is blocking the ramp at Gate 2");
    await main(page).getByLabel("Urgency", { exact: true }).selectOption("high");
    await main(page).getByRole("button", { name: "Send escalation" }).click();
    await page.getByRole("dialog", { name: "Send a high-urgency escalation?" }).getByRole("button", { name: "Send now" }).click();
    await expect(main(page).getByText(/Escalation sent\. Reference/)).toBeVisible();

    await expect(main(page).getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(main(page).getByText("Fewer than 3, hidden for privacy.").first()).toBeVisible();

    // The ambassador's demo role can't open admin tools.
    await page.goto("/admin/hubs");
    await setDemoRole(page, "Campus ambassador");
    await expect(main(page).getByRole("heading", { name: "You don't have access to this tool" })).toBeVisible();
    await setDemoRole(page, "Campus admin");
    await page.goto("/admin/incidents");
    await expect(main(page).getByRole("row", { name: /Hub shelf is blocking the ramp/ })).toContainText("Ambassador");
  });
});
