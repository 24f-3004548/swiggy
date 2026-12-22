import { test, expect, type Page } from "@playwright/test";

// The signed-out demo home shows Momo beside the food collage in the Quick Demo entry.
async function openHome(page: Page) {
  await page.route("**/api/session", (route) => route.fulfill({ json: { mode: "demo", signedIn: false, preferences: null } }));
  await page.goto("/");
  const momo = page.locator('[data-mascot="momo"]').first();
  await expect(momo).toBeVisible();
  return momo;
}

test("reduced motion renders one still frame and never animates", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const momo = await openHome(page);
  await expect(momo).toHaveAttribute("aria-hidden", "true");
  // Without WebGL in this browser the SVG stays; with it, one still frame replaces it. Never a live loop.
  await expect.poll(() => momo.getAttribute("data-mascot-stage"), { timeout: 15_000 }).toMatch(/still|fallback/);
  await page.waitForTimeout(1500);
  expect(await momo.getAttribute("data-mascot-stage")).not.toBe("live");
  if ((await momo.getAttribute("data-mascot-stage")) === "still") {
    const frame = () => momo.locator("canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
    const first = await frame();
    await page.waitForTimeout(800);
    expect(await frame()).toBe(first);
  }
});

test("without WebGL each mascot keeps its SVG illustration in the same box", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    const stub = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    };
    HTMLCanvasElement.prototype.getContext = stub as typeof original;
  });
  const momo = await openHome(page);
  const before = await momo.boundingBox();
  await page.waitForTimeout(2000);
  await expect(momo).toHaveAttribute("data-mascot-stage", "fallback");
  await expect(momo.locator("svg")).toHaveCSS("opacity", "1");
  await expect(momo.locator("canvas")).toHaveCSS("opacity", "0");
  expect(await momo.boundingBox()).toEqual(before);
});

test("in dark mode the SVG fallback keeps a clean black contact shadow", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("quad:theme", "dark");
    const original = HTMLCanvasElement.prototype.getContext;
    const stub = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    };
    HTMLCanvasElement.prototype.getContext = stub as typeof original;
  });
  const momo = await openHome(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(momo).toHaveAttribute("data-mascot-stage", "fallback");
  // The first ellipse is the contact shadow: pure black on dark, never the warm brown smudge.
  const shadow = momo.locator("svg ellipse").first();
  await expect(shadow).toHaveCSS("fill", "rgb(0, 0, 0)");
  const opacity = Number(await shadow.evaluate((node) => getComputedStyle(node).opacity));
  expect(opacity).toBeGreaterThan(0.2);
  expect(opacity).toBeLessThan(0.6);
});
