import { test, expect, type Page } from "@playwright/test";

/** Key pages that must render fully in the dark theme. */
const PAGES = ["/", "/pools", "/cart", "/orders", "/admin", "/vendor", "/dine-together", "/discover"];

/** sRGB relative luminance of an "rgb(r, g, b)" or "#rrggbb" colour. */
function luminance(color: string) {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  const parts = hex
    ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16))
    : (color.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  const [r, g, b] = parts.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

async function storeTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((value) => {
    try {
      localStorage.setItem("quad:theme", value);
    } catch {
      /* Storage blocked: the test will fail on the background check. */
    }
  }, theme);
}

/**
 * Solid white boxes in the first viewport, outside photos, the brand mark and
 * SVG artwork. Intentional raised surfaces use bg-raised (#24262b in dark).
 */
async function whiteBoxes(page: Page) {
  return page.evaluate(() => {
    const vh = window.innerHeight;
    const found: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      if (el.closest("img, picture, video, svg, canvas, [data-brand], [data-photo]")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4 || rect.bottom <= 0 || rect.top >= vh) continue;
      const bg = getComputedStyle(el).backgroundColor;
      if (bg === "rgb(255, 255, 255)" || bg === "rgba(255, 255, 255, 1)") {
        found.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)}`);
      }
    }
    return found;
  });
}

for (const path of PAGES) {
  test(`dark theme: ${path} has a dark page and no white panels`, async ({ page }) => {
    await storeTheme(page, "dark");
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.waitForLoadState("networkidle").catch(() => {});
    const body = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(luminance(body)).toBeLessThan(0.02);
    expect(await whiteBoxes(page)).toEqual([]);
  });
}

test("secondary text keeps 4.5:1 contrast on the page in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await storeTheme(page, theme);
    await page.goto("/credits");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const colors = await page.evaluate(() => {
      const probe = document.createElement("span");
      document.body.append(probe);
      probe.className = "text-secondary";
      const secondary = getComputedStyle(probe).color;
      probe.className = "text-brand-text";
      const brand = getComputedStyle(probe).color;
      probe.remove();
      return { secondary, brand, background: getComputedStyle(document.body).backgroundColor };
    });
    expect(contrast(colors.secondary, colors.background), `${theme} secondary`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.brand, colors.background), `${theme} brand text`).toBeGreaterThanOrEqual(4.5);
  }
});

test("artifacts adapt: ink strokes follow the foreground in dark", async ({ page }) => {
  await storeTheme(page, "dark");
  // Start the demo, then an empty order list shows the food-container artifact.
  await page.route("**/api/session", (route) => route.fulfill({ json: { mode: "demo", signedIn: false, preferences: null } }));
  await page.goto("/");
  await page.getByRole("button", { name: /Start Quick Demo/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/orders");
  const art = page.locator("[data-artifact]").first();
  await expect(art).toBeVisible();
  const { strokes, foreground } = await art.evaluate((svg) => ({
    strokes: Array.from(svg.querySelectorAll("[stroke]")).map((node) => getComputedStyle(node).stroke),
    foreground: getComputedStyle(document.body).color,
  }));
  expect(strokes).toContain(foreground);
  expect(strokes).not.toContain("rgb(20, 20, 20)");
});
