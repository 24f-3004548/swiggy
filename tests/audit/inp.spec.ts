import { test } from "@playwright/test";
import fs from "node:fs";

/**
 * Lab interaction latency (INP proxy): the longest Event Timing entry for a few
 * scripted interactions on a production build. Not field INP.
 */
type Timed = { __events: number[] };

test("interaction latency", async ({ browser }) => {
  test.setTimeout(180_000);
  const out: { interaction: string; maxMs: number }[] = [];
  for (const mobile of [false, true]) {
    const ctx = await browser.newContext(
      mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } },
    );
    await ctx.addInitScript(() => {
      localStorage.setItem("quad:preferences", JSON.stringify({ version: 1, campusId: "tiss-main", hubId: "tiss-main-gate", dietary: null, budgetPaise: 15000 }));
      const w = window as unknown as Timed;
      w.__events = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__events.push(e.duration); }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    });
    const page = await ctx.newPage();
    const measure = async (name: string, act: () => Promise<void>) => {
      await page.evaluate(() => ((window as unknown as Timed).__events = []));
      await act();
      await page.waitForTimeout(600);
      const max = await page.evaluate(() => Math.max(0, ...(window as unknown as Timed).__events));
      out.push({ interaction: `${mobile ? "mobile" : "desktop"}: ${name}`, maxMs: Math.round(max) });
    };
    await page.goto("/", { waitUntil: "networkidle" });
    await measure("open a category", () => page.getByRole("main").getByRole("link").filter({ hasText: /Biryani/ }).first().click());
    await page.goto("/food-guide", { waitUntil: "networkidle" });
    await measure("type in Food Guide", () => page.getByRole("main").getByRole("textbox").first().pressSequentially("veg lunch", { delay: 40 }));
    await page.goto("/restaurant/midnight-biryani", { waitUntil: "networkidle" });
    await measure("add to cart", () => page.getByRole("main").getByRole("button", { name: /^Add/ }).first().click());
    await page.goto("/settings", { waitUntil: "networkidle" });
    await measure("switch theme", () => page.getByRole("main").getByRole("radio", { name: "Dark" }).check());
    await ctx.close();
  }
  fs.writeFileSync("docs/audit/interaction-latency.json", JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out));
});
