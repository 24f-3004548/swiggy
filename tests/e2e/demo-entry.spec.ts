import { test, expect } from "@playwright/test";

test("Start Quick Demo goes straight to a photographed TISS menu and can exit", async ({ page }) => {
  await page.route("**/api/session", route => route.fulfill({json:{mode:"account",signedIn:false,preferences:null}}));
  await page.goto("/");
  await page.getByRole("main").getByRole("button", {name:/Start Quick Demo/}).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Midnight Biryani").first()).toBeVisible();
  await expect.poll(() => page.locator('main img').evaluateAll(images =>
    images.some(img => img instanceof HTMLImageElement && img.naturalWidth > 0 && img.currentSrc.includes("photos"))
  )).toBe(true);
  await page.reload();
  await expect(page.getByText("Midnight Biryani").first()).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Main Campus · Main Gate");
  await page.goto("/login");
  await page.getByRole("main").getByRole("button",{name:"Exit demo"}).click();
  // Exiting clears browser demo data only after an explicit confirmation.
  await page.getByRole("dialog").getByRole("button",{name:"Clear demo data and exit"}).click();
  await expect(page.getByRole("textbox",{name:"Email"})).toBeVisible();
});
