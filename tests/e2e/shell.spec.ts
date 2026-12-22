import { expect, test, type Page } from "@playwright/test";

/**
 * App shell: sidebar structure, the profile row and menu, the theme toggle,
 * the mobile Profile tab and /settings. Runs in the browser demo.
 */

async function seedDemo(page: Page, theme?: "light" | "dark") {
  await page.addInitScript(
    ([t]) => {
      if (sessionStorage.getItem("seeded")) return;
      if (t) localStorage.setItem("quad:theme", t);
      localStorage.setItem(
        "quad:preferences",
        JSON.stringify({ version: 1, campusId: "tiss-main", hubId: "tiss-main-gate", dietary: null, budgetPaise: null }),
      );
      sessionStorage.setItem("quad:demo-tab", "1");
      sessionStorage.setItem("seeded", "1");
    },
    [theme ?? null] as const,
  );
}

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-background").trim());

test.describe("desktop shell", () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "Desktop sidebar only"));

  test("sidebar lists the groups, no Account or Cart item, profile row at the bottom", async ({ page }) => {
    await seedDemo(page);
    await page.goto("/");
    const sidebar = page.locator("aside");
    await expect(sidebar.getByRole("link", { name: "Swiggy Quad home" })).toBeVisible();
    await expect(sidebar.getByRole("button", { name: /TISS Mumbai.*change pickup hub/ })).toBeVisible();

    const nav = sidebar.getByRole("navigation", { name: "Main" });
    for (const name of ["Home", "Explore", "Food Guide", "Smart Pools", "Zero-Wait", "Routines", "DineTogether", "Food Circles", "Campus Pulse", "Campus Map", "Orders", "Settings"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("heading", { name: "Campus" })).toBeVisible();
    await expect(nav.getByRole("heading", { name: "Personal" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: /^Account/ })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: /^Cart/ })).toHaveCount(0);
    // Demo tools live in the profile menu, not the main nav.
    await expect(nav.getByRole("link", { name: "Admin" })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: /^Cart/ })).toBeVisible();

    const profile = sidebar.getByRole("button", { name: /profile menu/ });
    await expect(profile).toContainText("Demo Student");
    await expect(profile).toContainText("TISS Mumbai");
    await expect(profile).toContainText("Demo");
    const asideBox = (await sidebar.boundingBox())!;
    const rowBox = (await profile.boundingBox())!;
    expect(asideBox.y + asideBox.height - (rowBox.y + rowBox.height)).toBeLessThan(80);
    // The sidebar never makes the page itself scroll.
    expect(asideBox.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  });

  test("profile menu: keyboard open, arrows, Escape and focus restore", async ({ page }) => {
    await seedDemo(page);
    await page.goto("/");
    const trigger = page.getByRole("button", { name: /profile menu/ });
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("menuitem", { name: "My profile" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem", { name: "My orders" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    // Wraps to the last item.
    await expect(menu.getByRole("menuitem", { name: "Exit demo" })).toBeFocused();
    await expect(menu.getByRole("menuitem", { name: "Reset demo" })).toBeVisible();
    await expect(menu.getByRole("group", { name: "Campus tools (demo)" })).toBeVisible();
    await expect(menu.getByRole("menuitemradio", { name: "Dark" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();

    // Click outside closes it.
    await trigger.click();
    await expect(menu).toBeVisible();
    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await expect(menu).toBeHidden();

    // Reset asks first.
    await trigger.click();
    await menu.getByRole("menuitem", { name: "Reset demo" }).click();
    const dialog = page.getByRole("dialog", { name: "Reset the demo?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("theme toggle switches without opening the menu and persists", async ({ page }) => {
    await seedDemo(page, "light");
    await page.goto("/");
    const toggle = page.getByRole("button", { name: "Switch to dark theme" });
    await toggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await background(page)).toBe("#101113");
  });
});

test("system dark preference applies when nothing is stored", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await seedDemo(page);
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  expect(await background(page)).toBe("#101113");
});

test("no white flash: the stored dark theme is set before first paint", async ({ page }) => {
  await seedDemo(page, "dark");
  // Read the colour from the first parsed document, before hydration.
  await page.addInitScript(() => {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        (window as unknown as { firstPaintBg: string }).firstPaintBg = getComputedStyle(document.body).backgroundColor;
      },
      { once: true },
    );
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const bg = await page.evaluate(() => (window as unknown as { firstPaintBg: string }).firstPaintBg);
  expect(bg).toBe("rgb(16, 17, 19)");
});

test.describe("mobile shell", () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, "Mobile bottom bar only"));

  test("Profile tab reaches /settings with every destination", async ({ page }) => {
    await seedDemo(page);
    await page.goto("/");
    const bar = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    for (const name of ["Home", "Explore", "Food Guide", "Pools", "Profile"]) {
      await expect(bar.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("banner").getByRole("link", { name: /^Cart/ })).toBeVisible();
    await bar.getByRole("link", { name: "Profile" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    const more = main.getByRole("region", { name: "More from Quad" });
    for (const name of ["Zero-Wait", "Routines", "Orders", "DineTogether", "Campus Map", "Food Circles", "Campus Pulse", "Connected services"]) {
      await expect(more.getByRole("link", { name })).toBeVisible();
    }
    await expect(main.getByRole("radiogroup", { name: "Appearance" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Reset demo" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Exit demo" })).toBeVisible();

    await main.getByRole("radio", { name: "Dark" }).check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await main.getByRole("radio", { name: "System" }).check();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });
});
