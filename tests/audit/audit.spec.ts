import { test } from "@playwright/test";
import fs from "node:fs";

type Vitals = { __lcp: number; __cls: number };
type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean };
type Row = { width: number; page: string; theme: string };
const OUT = "docs/audit";
const PAGES = ["/", "/explore", "/food-guide", "/restaurant/midnight-biryani", "/cart", "/pools", "/orders", "/zero-wait", "/routines", "/dine-together", "/circles", "/campus", "/discover", "/login", "/onboarding", "/admin", "/admin/hubs", "/vendor", "/staff", "/ambassador", "/settings/social", "/settings", "/credits"];
const WIDTHS = [360, 390, 768, 820, 1024, 1280, 1440, 1512];
const THEMES = ["light", "dark"] as const;
const SHOTS = new Set([360, 820, 1440]);
const results: Row[] = [];
test.describe.configure({ mode: "serial" });
for (const theme of THEMES) for (const w of WIDTHS) test(`audit ${theme} ${w}`, async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 768 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768 });
  await ctx.addInitScript((t) => {
    localStorage.setItem("quad:theme", t);
    localStorage.setItem("quad:preferences", JSON.stringify({ version: 1, campusId: "tiss-main", hubId: "tiss-main-gate", dietary: null, budgetPaise: 15000 }));
    localStorage.setItem("quad:demo-cart:tiss-main-gate", JSON.stringify({ v: 1, version: 1, restaurantId: "midnight-biryani", lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] }));
    const v = window as unknown as Vitals;
    v.__lcp = 0;
    v.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) v.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries() as Shift[]) if (!e.hadRecentInput) v.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  }, theme);
  const page = await ctx.newPage();
  for (const p of PAGES) {
    await page.goto(p, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const m = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const small = [...document.querySelectorAll("main a, main button, main input, main select, nav a")].filter((el) => {
        const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        return r.width > 0 && cs.visibility !== "hidden" && (r.height < 24 || r.width < 24) && !(el as HTMLInputElement).type?.match(/checkbox|radio/);
      }).length;
      return { overflow: document.documentElement.scrollWidth - vw, lcp: Math.round((window as unknown as Vitals).__lcp), cls: +(window as unknown as Vitals).__cls.toFixed(3), smallTargets: small };
    });
    results.push({ width: w, page: p, theme, ...m });
    if (SHOTS.has(w)) await page.screenshot({ path: `${OUT}/screens/${theme}-${w}-${p === "/" ? "home" : p.slice(1).replaceAll("/", "_")}.png` });
  }
  await ctx.close();
  fs.writeFileSync(`${OUT}/measurements-${theme}-${w}.json`, JSON.stringify(results.filter((r) => r.width === w && r.theme === theme), null, 1));
});
