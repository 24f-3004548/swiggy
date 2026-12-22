import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Evidence groups:
 * - "food guide, integrated" runs Worker B's real /api/food-guide with its
 *   deterministic rules engine (no Sarvam, MCP or Supabase credentials).
 * - "food guide, mocked" stubs the endpoint to exercise failures. A mocked
 *   provider failure is not evidence that a live provider was used.
 */


type SeedPool = { id: string; restaurantId: string; others: number; capacity?: number; joined?: boolean };

async function seed(
  page: Page,
  o: { dietary?: string | null; budgetPaise?: number | null; cart?: { restaurantId: string; itemId: string } | null; pools?: SeedPool[] } = {},
) {
  await page.addInitScript((opts) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const now = Date.now();
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "quad-demo-campus", hubId: "gate-2", dietary: opts.dietary ?? null, budgetPaise: opts.budgetPaise ?? null }),
    );
    if (opts.cart) {
      localStorage.setItem(
        "quad:demo-cart:gate-2",
        JSON.stringify({ v: 1, version: 1, restaurantId: opts.cart.restaurantId, lines: [{ itemId: opts.cart.itemId, quantity: 1 }] }),
      );
    }
    localStorage.setItem(
      "quad:demo-pools",
      JSON.stringify({
        v: 1,
        pools: (opts.pools ?? []).map((p) => ({
          id: p.id,
          restaurantId: p.restaurantId,
          hubId: "gate-2",
          capacity: p.capacity ?? 6,
          closesAt: now + 12 * 60_000,
          others: p.others,
          joined: p.joined ?? false,
          cancelled: false,
          version: 1,
        })),
        requests: {},
        events: [],
        seededAt: { "gate-2": now, "hostel-b": now },
      }),
    );
  }, o);
}

function main(page: Page) {
  return page.getByRole("main");
}

function composer(page: Page) {
  return page.getByRole("textbox", { name: "Tell Food Guide what you're craving" });
}

async function ask(page: Page, query: string) {
  await composer(page).fill(query);
  await composer(page).press("Enter");
  await expect(main(page).getByRole("heading", { name: `“${query}”` })).toBeVisible();
  await expect(main(page).getByText("Finding meals at your hub…")).toHaveCount(0);
}

function cards(page: Page) {
  return main(page).getByRole("article");
}

function filters(page: Page) {
  return main(page).getByRole("list", { name: "Filters applied" });
}

/** Rupees from a card's estimate box, e.g. "Solo, est." → 180. */
async function estimate(card: Locator, label: RegExp) {
  const text = await card.locator("dl > div").filter({ hasText: label }).first().innerText();
  return Number(text.match(/₹([\d,.]+)/)![1].replace(/,/g, ""));
}

test.describe("food guide, integrated", () => {
  test("real endpoint falls back safely when providers are unavailable and keeps cart actions", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Bhai 150 ke andar kuch spicy bata");

    await expect(main(page).getByRole("status")).toContainText(
      "Food Guide couldn't reach live restaurant data. Showing demo results.",
    );
    await expect(main(page).getByText("Demo results", { exact: true })).toBeVisible();
    expect(await cards(page).count()).toBeGreaterThan(0);

    const result = cards(page).first();
    const name = (await result.getByRole("heading", { level: 3 }).innerText()).trim();
    await result.getByRole("button", { name: `Add ${name}` }).click();
    await expect(result.getByRole("group", { name: `${name} quantity` })).toContainText("1");
    await page.goto("/cart");
    await expect(main(page)).toContainText(name);
  });

  test("starts with prompts and filters, not an empty chat", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await expect(main(page).getByRole("heading", { level: 1, name: /Food Guide/ })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: "Try asking" })).toBeVisible();
    await expect(main(page).getByRole("group", { name: "Budget" }).getByRole("button", { name: "Under ₹150" })).toBeVisible();
    await expect(main(page).getByRole("group", { name: "Dietary" }).getByRole("button", { name: "Vegetarian" })).toBeVisible();
    await expect(main(page).getByRole("group", { name: "Cravings" }).getByRole("button", { name: "Spicy" })).toBeVisible();
  });

  test("English: filling under ₹150 keeps every complete estimate within budget", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Find something filling under ₹150");
    await expect(filters(page)).toContainText("Under ₹150");
    await expect(main(page).getByText("Demo results", { exact: true })).toBeVisible();
    const count = await cards(page).count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const card = cards(page).nth(i);
      const solo = await estimate(card, /^Solo/);
      if (solo > 150) await expect(card).toContainText("Fits your budget only with the pool.");
      await expect(card).toContainText(/Packaging ₹[\d.]+ · Tax ₹[\d.]+/);
    }
  });

  test("Hinglish: 150 ke andar spicy", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Bhai 150 ke andar kuch spicy bata");
    await expect(filters(page)).toContainText("Under ₹150");
    await expect(filters(page)).toContainText(/Spicy/);
    const count = await cards(page).count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) await expect(cards(page).nth(i)).toContainText("Spicy");
  });

  test("dietary: vegetarian under ₹200 shows no meat or egg dishes", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Show vegetarian meals under ₹200");
    await expect(filters(page)).toContainText("Under ₹200");
    const count = await cards(page).count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expect(cards(page).nth(i)).not.toContainText("Non-veg");
      await expect(cards(page).nth(i)).not.toContainText(/\bEgg\b/);
    }
  });

  test("follow-ups keep earlier filters: make it vegetarian, then cheaper", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Find something filling under ₹150");
    await ask(page, "Make it vegetarian");
    await expect(filters(page)).toContainText("Under ₹150");
    await expect(filters(page)).toContainText(/Veg/);
    for (let i = 0; i < (await cards(page).count()); i++) await expect(cards(page).nth(i)).not.toContainText("Non-veg");
    await expect(main(page).getByRole("region", { name: "Earlier in this search" })).toContainText("Find something filling under ₹150");

    await ask(page, "Show cheaper options");
    await expect(filters(page)).toContainText("Under ₹150");
    const totals: number[] = [];
    for (let i = 0; i < (await cards(page).count()); i++) totals.push(await estimate(cards(page).nth(i), /^Solo/));
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
  });

  test("with my roommate shows a hypothetical pooled estimate, labelled as such", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "What can I order with my roommate?");
    const first = cards(page).first();
    await expect(first).toContainText("If you and your roommate pool, est.");
    expect(await estimate(first, /roommate/)).toBeLessThan(await estimate(first, /^Solo/));
    await expect(first.getByRole("link", { name: "Start a pool" })).toBeVisible();
  });

  test("a pool with zero delivery: explicit confirmation before joining", async ({ page }) => {
    await seed(page, { pools: [{ id: "demo-rolls", restaurantId: "night-owl-rolls", others: 3 }] });
    await page.goto("/food-guide");
    await ask(page, "Find me a pool with zero delivery");
    const card = cards(page).first();
    await expect(card).toContainText("If you join the pool, est.");
    await expect(card).toContainText("3 joined");
    await card.getByRole("button", { name: "Join pool" }).click();
    const dialog = page.getByRole("dialog", { name: "Join the Night Owl Rolls pool?" });
    await expect(dialog).toContainText("Delivery would be est. ₹0 each once you join.");
    await expect(dialog.getByRole("button", { name: "Not now" })).toBeFocused();
    await dialog.getByRole("button", { name: "Not now" }).click();
    await expect(card.getByRole("button", { name: "Join pool" })).toBeFocused();
    // Nothing joined without confirmation.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quad:demo-pools")!).pools[0].joined)).toBe(false);

    await card.getByRole("button", { name: "Join pool" }).click();
    await dialog.getByRole("button", { name: "Join pool" }).click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quad:demo-pools")!).pools[0].joined)).toBe(true);
    await card.getByRole("link", { name: "Review pool" }).click();
    await expect(page).toHaveURL(/\/pools\/demo-rolls$/);
    await expect(main(page).getByRole("button", { name: "Leave pool" })).toBeVisible();
  });

  test("add to cart uses the real cart and asks before replacing another restaurant's", async ({ page }) => {
    await seed(page, { cart: { restaurantId: "campus-dosa-co", itemId: "masala-dosa" } });
    await page.goto("/food-guide");
    await ask(page, "Something spicy");
    const card = cards(page).filter({ hasNotText: "Campus Dosa Co." }).first();
    const name = (await card.getByRole("heading", { level: 3 }).innerText()).trim();
    await card.getByRole("button", { name: `Add ${name}` }).click();
    const dialog = page.getByRole("dialog", { name: "Start a new cart?" });
    await expect(dialog.getByRole("button", { name: "Keep current cart" })).toBeFocused();
    await dialog.getByRole("button", { name: "Keep current cart" }).click();
    await expect(page.getByRole("banner").getByRole("link", { name: /^Cart, 1 item/ })).toBeVisible();

    await card.getByRole("button", { name: `Add ${name}` }).click();
    await dialog.getByRole("button", { name: "Start new cart" }).click();
    await expect(card.getByRole("group", { name: `${name} quantity` })).toContainText("1");
    await page.goto("/cart");
    await expect(main(page)).toContainText(name);
    await expect(main(page)).not.toContainText("Masala Dosa");
  });

  test("no matches offers refinements and a new search; new search keeps recents", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Vegan biryani under ₹50");
    await expect(main(page).getByRole("heading", { name: "No meals match all of that." })).toBeVisible();
    await main(page).getByRole("button", { name: "New search" }).first().click();
    await expect(main(page).getByRole("heading", { name: "Try asking" })).toBeVisible();
    await expect(main(page).getByRole("region", { name: "Recent searches" })).toContainText("Vegan biryani under ₹50");
    await main(page).getByRole("button", { name: "Clear recent" }).click();
    await expect(main(page).getByRole("region", { name: "Recent searches" })).toHaveCount(0);
  });

  test("keyboard: chips and composer work without a pointer, and the draft survives navigation", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await composer(page).focus();
    await page.keyboard.type("Something high protein near Gate 2");
    await page.goto("/explore");
    await page.goto("/food-guide");
    await expect(composer(page)).toHaveValue("Something high protein near Gate 2");
    await composer(page).press("Enter");
    await expect(main(page).getByRole("heading", { name: "“Something high protein near Gate 2”" })).toBeVisible();
    await expect(cards(page).first()).toBeVisible();
    await expect(composer(page)).toHaveValue("");

    const refine = main(page).getByRole("group", { name: "Refine" }).getByRole("button").first();
    await refine.focus();
    await page.keyboard.press("Enter");
    await expect(main(page).getByRole("region", { name: "Earlier in this search" })).toContainText("high protein");
  });

  test("entry points: Home card, Explore empty state and the bottom bar", async ({ page }) => {
    await seed(page);
    await page.goto("/");
    await main(page).getByRole("link", { name: /Tell us what you're craving/ }).click();
    await expect(page).toHaveURL(/\/food-guide$/);

    await page.goto("/explore?q=zzzz");
    const empty = main(page).locator("section").filter({ has: page.getByRole("heading", { name: "No meals match these filters." }) });
    await empty.getByRole("link", { name: "Ask Food Guide" }).click();
    await expect(main(page).getByRole("heading", { name: "“zzzz”" })).toBeVisible();
    await expect(page).toHaveURL(/\/food-guide$/);

    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /^Food Guide/ }).click();
    await expect(page).toHaveURL(/\/food-guide$/);
  });

  test("no horizontal overflow, and the composer stays reachable", async ({ page }) => {
    await seed(page);
    await page.goto("/food-guide");
    await ask(page, "Find something filling under ₹150");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.mouse.wheel(0, 3000);
    await expect(composer(page)).toBeInViewport();
  });
});

// ---------------------------------------------------------------------------

function guideResponse(overrides: Record<string, unknown> = {}) {
  return {
    queryId: "q-1",
    intent: {
      budgetPaise: null, dietary: null, categories: [], restaurantIds: [], terms: [], spicy: null,
      highProtein: false, filling: false, poolOnly: false, zeroDelivery: false, groupSize: null, hubId: null, sort: "best",
      campusId: null, mentionedHubIds: [], mealTime: null, wantsSchedule: false,
    },
    understood: ["Gate 2"],
    message: "One option at Gate 2.",
    clarification: null,
    campusMismatch: null,
    hubAmbiguity: null,
    results: [
      {
        itemId: "spicy-paneer-rice-bowl",
        name: "Spicy Paneer Rice Bowl",
        description: "",
        restaurant: { id: "midnight-biryani", name: "Midnight Biryani", cuisines: ["Biryani", "Rice bowls"] },
        category: "Rice bowls",
        dietary: "vegetarian",
        spicy: true,
        attributes: { filling: true, highProtein: false, source: "simulated-catalog" },
        price: { subtotalPaise: 12900, packagingPaise: 500, taxPaise: 600, soloDeliveryPaise: 4000, soloTotalPaise: 18000 },
        pool: null,
        group: null,
        fitsBudgetOnlyWithPool: false,
        matchesCart: false,
        reasons: ["Spicy and filling"],
      },
    ],
    followUps: [],
    liveListings: [],
    provenance: { intent: "rules", catalog: "demo", pools: "browser-demo" },
    providers: { sarvam: "failed", swiggyMcp: "unconfigured" },
    source: "demo",
    fallbackReason: null,
    generatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test.describe("food guide, mocked", () => {
  test("a provider failure shows the fallback reason and still answers (mocked)", async ({ page }) => {
    await seed(page);
    await page.route("**/api/food-guide", (route) =>
      route.fulfill({ json: guideResponse({ fallbackReason: "Food Guide couldn't reach live restaurant data. Showing demo results." }) }),
    );
    await page.goto("/food-guide");
    await ask(page, "Something spicy");
    await expect(main(page).getByRole("status").filter({ hasText: "couldn't reach live restaurant data" })).toBeVisible();
    await expect(cards(page)).toHaveCount(1);
    await expect(main(page).getByText("Demo results", { exact: true })).toBeVisible();
  });

  test("a failed request keeps the question and retries (mocked)", async ({ page }) => {
    await seed(page);
    let fail = true;
    await page.route("**/api/food-guide", (route) =>
      fail
        ? route.fulfill({ status: 500, json: { error: { code: "internal_error", message: "x" } } })
        : route.fulfill({ json: guideResponse() }),
    );
    await page.goto("/food-guide");
    await ask(page, "Something spicy");
    await expect(main(page).getByRole("alert")).toContainText("Food Guide couldn't reach live restaurant data. Try again.");
    fail = false;
    await main(page).getByRole("button", { name: "Try again" }).click();
    await expect(cards(page)).toHaveCount(1);
  });

  test("a slow answer shows a skeleton, and a newer question replaces it (mocked)", async ({ page }) => {
    await seed(page);
    let calls = 0;
    await page.route("**/api/food-guide", async (route) => {
      calls += 1;
      if (calls === 1) await new Promise((r) => setTimeout(r, 1500));
      await route.fulfill({ json: guideResponse({ message: calls === 1 ? "First answer." : "Second answer." }) }).catch(() => {});
    });
    await page.goto("/food-guide");
    await composer(page).fill("first");
    await composer(page).press("Enter");
    await expect(main(page).getByText("Finding meals at your hub…")).toBeVisible();
    await composer(page).fill("second");
    await composer(page).press("Enter");
    await expect(main(page).getByText("Second answer.")).toBeVisible();
    await page.waitForTimeout(1700);
    await expect(main(page).getByText("First answer.")).toHaveCount(0);
  });

  test("rate limiting explains itself (mocked)", async ({ page }) => {
    await seed(page);
    await page.route("**/api/food-guide", (route) =>
      route.fulfill({ status: 429, json: { error: { code: "rate_limited", message: "x" } } }),
    );
    await page.goto("/food-guide");
    await ask(page, "Something spicy");
    await expect(main(page).getByRole("alert")).toContainText("Too many searches at once");
  });
});

// ---------------------------------------------------------------------------

async function seedTiss(page: Page, hubId = "tiss-main-gate") {
  await page.addInitScript((hub) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "quad:preferences",
      JSON.stringify({ version: 1, campusId: "tiss-main", hubId: hub, dietary: null, budgetPaise: null }),
    );
  }, hubId);
}

test.describe("food guide, TISS campus", () => {
  test("offers campus starter prompts on a TISS campus only", async ({ page }) => {
    await seedTiss(page);
    await page.goto("/food-guide");
    const prompts = main(page).getByRole("region", { name: "Around campus" });
    for (const q of [
      "Lunch before my next lecture",
      "Hostel 3 ke liye ₹150 mein kuch bata",
      "New Campus mein chai",
      "Amphitheatre ke paas pool hai?",
      "Schedule lunch at 1 PM",
      "Something vegetarian at Main Gate",
    ]) {
      await expect(prompts.getByRole("button", { name: q })).toBeVisible();
    }
    await expect(main(page)).toContainText("Ask for a meal at Main Campus · Main Gate");
  });

  test("a campus mismatch explains the difference and never switches without confirmation (mocked)", async ({ page }) => {
    await seedTiss(page);
    await page.route("**/api/food-guide", (route) =>
      route.fulfill({
        json: guideResponse({
          campusMismatch: { mentionedCampusId: "tiss-new", mentionedHubId: "tiss-new-hostel-5", currentCampusId: "tiss-main" },
        }),
      }),
    );
    await page.goto("/food-guide");
    await ask(page, "Hostel 5 ke paas kuch spicy");
    await expect(main(page)).toContainText("You're set to Main Campus · Main Gate. Hostel 5 is on New Campus.");
    // The mismatch notice adds no extra articles: results stay countable.
    await expect(cards(page)).toHaveCount(1);

    await main(page).getByRole("button", { name: "Switch to New Campus · Hostel 5" }).click();
    // Nothing has changed yet.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quad:preferences")!).hubId)).toBe("tiss-main-gate");
    await expect(main(page).getByRole("button", { name: "Confirm switch" })).toBeFocused();
    await main(page).getByRole("button", { name: "Cancel" }).click();
    await main(page).getByRole("button", { name: "Keep Main Campus" }).click();
    await expect(main(page)).toContainText("Keeping Main Campus · Main Gate.");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("quad:preferences")!).campusId)).toBe("tiss-main");
  });

  test("confirming a campus switch moves pickup and asks again there (mocked)", async ({ page }) => {
    await seedTiss(page);
    await page.route("**/api/food-guide", (route) =>
      route.fulfill({
        json: guideResponse({
          campusMismatch: { mentionedCampusId: "tiss-new", mentionedHubId: "tiss-new-hostel-5", currentCampusId: "tiss-main" },
        }),
      }),
    );
    await page.goto("/food-guide");
    await ask(page, "Hostel 5 ke paas kuch spicy");
    await main(page).getByRole("button", { name: "Switch to New Campus · Hostel 5" }).click();
    await main(page).getByRole("button", { name: "Confirm switch" }).click();
    await expect(main(page)).toContainText("Ask for a meal at New Campus · Hostel 5");
    await expect(main(page).getByRole("heading", { name: "“Hostel 5 ke paas kuch spicy”" })).toBeVisible();
    const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem("quad:preferences")!));
    expect(prefs).toMatchObject({ campusId: "tiss-new", hubId: "tiss-new-hostel-5" });
  });

  test("scheduling: demo windows link to Zero-Wait and reserve nothing", async ({ page }) => {
    await seedTiss(page);
    await page.goto("/food-guide");
    await ask(page, "Schedule lunch at 1 PM");
    const windows = main(page).getByRole("region", { name: "Zero-Wait windows at Main Campus · Main Gate" });
    await expect(windows).toContainText("Estimated");
    await expect(windows).toContainText("Closest to 1:00 pm");
    const links = windows.getByRole("link", { name: /Review and reserve/ });
    await expect(links.first()).toBeVisible();
    expect(await links.count()).toBeLessThanOrEqual(3);
    await expect(windows).toContainText(/Estimated arrival/);
    // 1:00 pm is nearly full in the simulation, so it is marked as such.
    await expect(windows).toContainText("Few left");
    const href = await links.first().getAttribute("href");
    expect(href).toMatch(/^\/zero-wait\?restaurant=[a-z-]+&hub=tiss-main-gate&time=\d{2}(:|%3A)\d{2}&date=\d{4}-\d{2}-\d{2}$/);

    const reservations = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("quad:demo-zero-wait:demo") ?? "null")?.reservations?.length ?? 0);
    expect(await reservations()).toBe(0);
    await links.first().click();
    await expect(page).toHaveURL(/\/zero-wait\?/);
    await expect(main(page).getByRole("heading", { level: 1, name: /Zero-Wait/ })).toBeVisible();
    expect(await reservations()).toBe(0);
  });

  test("scheduling: server windows show Few left and never reserve (mocked)", async ({ page }) => {
    await seedTiss(page);
    const start = new Date(Date.now() + 2 * 60 * 60_000);
    start.setUTCSeconds(0, 0);
    const iso = (offsetMin: number) => new Date(start.getTime() + offsetMin * 60_000).toISOString();
    await page.route("**/api/food-guide", (route) =>
      route.fulfill({
        json: guideResponse({
          intent: { ...guideResponse().intent, wantsSchedule: true, desiredTime: "13:00", mealTime: "lunch" },
          zeroWaitWindows: [
            {
              id: "s1", slotId: "s1", hubId: "tiss-main-gate", campusId: "tiss-main", restaurantId: "desi-thali-house",
              restaurantName: "Desi Thali House", startsAt: iso(0), endsAt: iso(10),
              estimatedArrival: { from: iso(-4), to: iso(6) }, status: "limited", remaining: 2, desiredTime: "13:00",
              estimatedTotalPaise: 14000, verified: true, simulated: true,
            },
          ],
        }),
      }),
    );
    await page.goto("/food-guide");
    await ask(page, "Schedule lunch at 1 PM");
    const windows = main(page).getByRole("region", { name: "Zero-Wait windows at Main Campus · Main Gate" });
    await expect(windows).toContainText("Desi Thali House");
    await expect(windows).toContainText("Few left");
    await expect(windows.getByRole("link", { name: /Review and reserve/ })).toHaveAttribute(
      "href",
      /\/zero-wait\?restaurant=desi-thali-house&hub=tiss-main-gate&time=/,
    );
    await expect(windows.getByRole("button")).toHaveCount(0);
  });

  test("an ambiguous Main Gate asks which campus (mocked)", async ({ page }) => {
    await seedTiss(page);
    const queries: string[] = [];
    await page.route("**/api/food-guide", async (route) => {
      queries.push((route.request().postDataJSON() as { query: string }).query);
      await route.fulfill({
        json: guideResponse({
          hubAmbiguity: {
            label: "Main Gate",
            options: [
              { hubId: "tiss-main-gate", campusId: "tiss-main", label: "Main Campus · Main Gate" },
              { hubId: "tiss-new-gate", campusId: "tiss-new", label: "New Campus · Main Gate" },
            ],
          },
          followUps: [
            { label: "Main Campus · Main Gate", query: "Main Campus" },
            { label: "New Campus · Main Gate", query: "New Campus" },
          ],
        }),
      });
    });
    await page.goto("/food-guide");
    await ask(page, "Main gate pe chai");
    const choice = main(page).getByRole("group", { name: "Which Main Gate?" });
    await expect(choice.getByRole("button")).toHaveCount(2);
    await expect(main(page).getByRole("group", { name: "Refine" })).toHaveCount(0);
    await choice.getByRole("button", { name: "New Campus · Main Gate" }).click();
    await expect.poll(() => queries.at(-1)).toBe("New Campus");
  });
});
