import { expect, test, type Page } from "@playwright/test";

/** Quick Demo: entry, Enter shortcut, TISS defaults, reset and exit. Browser-only, no services needed. */

const main = (page: Page) => page.getByRole("main");
const startButton = (page: Page) => main(page).getByRole("button", { name: /Start Quick Demo/ });

async function expectTissHome(page: Page) {
  await expect(page).toHaveURL("/");
  await expect(main(page).getByRole("link", { name: /Pickup at Main Campus · Main Gate/ })).toBeVisible();
  await expect(main(page)).toContainText("₹150 budget");
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem("quad:preferences") ?? "{}"));
  expect(prefs).toMatchObject({ campusId: "tiss-main", hubId: "tiss-main-gate", budgetPaise: 15000, dietary: null });
  expect(await page.evaluate(() => sessionStorage.getItem("quad:demo-tab"))).toBe("1");
}

test.describe("quick demo", () => {
  test("starts a populated TISS marketplace with no questions, and photos load", async ({ page }) => {
    await page.goto("/");
    await expect(main(page).getByRole("heading", { level: 1, name: "What’s cooking at TISS?" })).toBeVisible();
    await expect(main(page).getByRole("link", { name: /Set up campus manually/ })).toHaveAttribute("href", "/onboarding");
    await startButton(page).click();
    await expectTissHome(page);

    // Restaurants, a scenario pool and meals within the ₹150 budget.
    await expect(main(page).getByRole("heading", { name: /Restaurants at Main Campus · Main Gate/ })).toBeVisible();
    await expect(main(page).getByRole("region", { name: /Meals under ₹150/ })).toContainText("est. total");
    await expect(main(page).getByRole("region", { name: /Pools at Main Campus · Main Gate/ })).toContainText("Midnight Biryani");

    // Photos in the lead rail load.
    const hero = main(page).getByRole("region", { name: /Popular at Main Campus · Main Gate/ });
    await expect(hero.getByRole("listitem")).not.toHaveCount(0);
    await expect
      .poll(() =>
        hero.locator("img").evaluateAll((images) =>
          images.slice(0, 2).every((img) => img instanceof HTMLImageElement && img.naturalWidth > 0),
        ),
      )
      .toBe(true);

    // The scenario is built once and survives a reload unchanged.
    const scenario = await page.evaluate(() => localStorage.getItem("quad:demo-scenario"));
    expect(scenario).not.toBeNull();
    await page.reload();
    await expect(main(page).getByRole("link", { name: /Pickup at Main Campus · Main Gate/ })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("quad:demo-scenario"))).toBe(scenario);
  });

  test("Enter starts the demo, but never while typing in a field", async ({ page }) => {
    await page.goto("/");
    await expect(startButton(page)).toBeVisible();
    await expect(startButton(page)).toContainText("Enter ↵");

    // Typing into a search box and pressing Enter belongs to that field.
    const field = page.getByRole("searchbox").filter({ visible: true }).first();
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.setAttribute("aria-label", "Scratch field");
      input.id = "scratch-field";
      document.querySelector("main")?.prepend(input);
    });
    const scratch = page.getByRole("textbox", { name: "Scratch field" });
    await scratch.fill("biryani");
    await scratch.press("Enter");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => sessionStorage.getItem("quad:demo-tab"))).toBeNull();
    if ((await field.count()) > 0) {
      await field.fill("dosa");
      await field.press("Enter");
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => sessionStorage.getItem("quad:demo-tab"))).toBeNull();
      await page.goto("/");
    }

    // With focus on the page itself, Enter starts the demo.
    await expect(startButton(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Enter");
    await expectTissHome(page);
  });

  test("works when the session service fails", async ({ page }) => {
    await page.route("**/api/session", (route) =>
      route.fulfill({ status: 500, json: { error: { code: "internal", message: "Something went wrong." } } }),
    );
    await page.goto("/");
    await expect(startButton(page)).toBeVisible();
    await startButton(page).click();
    await expectTissHome(page);
  });

  test("reset asks first when there is progress, keeps the theme and rebuilds the scenario", async ({ page }) => {
    await page.goto("/");
    await startButton(page).click();
    await expectTissHome(page);
    const before = await page.evaluate(() => localStorage.getItem("quad:demo-scenario"));
    await page.evaluate(() => {
      localStorage.setItem("quad:theme", "dark");
      localStorage.setItem(
        "quad:demo-cart:tiss-main-gate",
        JSON.stringify({ v: 1, version: 1, restaurantId: "midnight-biryani", lines: [{ itemId: "veg-dum-biryani", quantity: 1 }] }),
      );
    });

    await page.goto("/login");
    await main(page).getByRole("button", { name: "Reset demo" }).click();
    const dialog = page.getByRole("dialog", { name: "Reset the demo?" });
    await dialog.getByRole("button", { name: "Keep my progress" }).click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("quad:demo-cart:tiss-main-gate"))).not.toBeNull();

    await main(page).getByRole("button", { name: "Reset demo" }).click();
    await dialog.getByRole("button", { name: "Reset demo" }).click();
    await expectTissHome(page);
    expect(await page.evaluate(() => localStorage.getItem("quad:theme"))).toBe("dark");
    expect(await page.evaluate(() => localStorage.getItem("quad:demo-cart:tiss-main-gate"))).toBeNull();
    const after = await page.evaluate(() => localStorage.getItem("quad:demo-scenario"));
    expect(after).not.toBeNull();
    expect(after).not.toBe(before);

    // Without progress, reset needs no confirmation.
    await page.goto("/login");
    await main(page).getByRole("button", { name: "Reset demo" }).click();
    await expectTissHome(page);
  });

  test("exit clears demo data, keeps the theme and returns to the entry", async ({ page }) => {
    await page.goto("/");
    await startButton(page).click();
    await expectTissHome(page);
    await page.evaluate(() => localStorage.setItem("quad:theme", "light"));
    await page.goto("/login");
    await main(page).getByRole("button", { name: "Exit demo" }).click();
    await page.getByRole("dialog", { name: "Exit the demo?" }).getByRole("button", { name: "Clear demo data and exit" }).click();
    await expect(page).toHaveURL("/login");
    const keys = await page.evaluate(() => Object.keys(localStorage));
    expect(keys.filter((k) => k === "quad:preferences" || k.startsWith("quad:demo-"))).toEqual([]);
    expect(keys).toContain("quad:theme");
    expect(await page.evaluate(() => sessionStorage.getItem("quad:demo-tab"))).toBeNull();
  });

  test("demo controls change campus and pickup hub", async ({ page }) => {
    await page.goto("/");
    await startButton(page).click();
    await expectTissHome(page);
    await page.goto("/login");
    await expect(main(page).getByRole("link", { name: "Change campus" })).toHaveAttribute("href", "/onboarding");
    await expect(main(page).getByRole("link", { name: "Change pickup hub" })).toHaveAttribute("href", "/campus");
  });
});
