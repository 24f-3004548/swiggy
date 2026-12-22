import { test, expect } from "@playwright/test";

test("Try demo goes straight to a photographed Gate 2 menu and can exit", async ({ page }) => {
  await page.route("**/api/session", route => route.fulfill({json:{mode:"account",signedIn:false,preferences:null}}));
  await page.goto("/");
  await page.getByRole("button", {name:"Try demo"}).click();
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.getByText("Midnight Biryani").first()).toBeVisible();
  await expect.poll(() => page.locator('main img').evaluateAll(images =>
    images.some(img => img instanceof HTMLImageElement && img.naturalWidth > 0 && img.currentSrc.includes("photos"))
  )).toBe(true);
  await page.reload();
  await expect(page.getByText("Midnight Biryani").first()).toBeVisible();
  await page.goto("/login");
  await page.getByRole("button",{name:"Exit demo"}).click();
  await expect(page.getByRole("textbox",{name:"Email"})).toBeVisible();
});
