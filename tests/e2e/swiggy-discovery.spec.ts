import { expect, test } from "@playwright/test";

test("waits for a non-empty query before requesting live Swiggy listings", async ({ page }) => {
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { mode: "account", signedIn: true, preferences: null } }),
  );
  await page.route("**/api/swiggy/status", (route) =>
    route.fulfill({
      json: {
        state: "connected",
        guestDiscovery: false,
        expiresAt: "2026-12-27T10:35:00.000Z",
        reason: null,
        attribution: "Powered by Swiggy",
      },
    }),
  );

  const searches: URL[] = [];
  await page.route("**/api/swiggy/restaurants**", async (route) => {
    const url = new URL(route.request().url());
    searches.push(url);
    return route.fulfill({
      json: {
        source: "swiggy_live",
        provider: "Swiggy",
        attribution: "Powered by Swiggy",
        fetchedAt: "2026-12-22T17:00:00.000Z",
        location: {
          campusId: "tiss-main",
          label: "Main Campus",
          latitude: 19,
          longitude: 72,
          precision: "campus",
          verification: "verified",
        },
        query: url.searchParams.get("query") ?? "",
        restaurants: [],
        nextOffset: null,
        hasMore: false,
      },
    });
  });

  await page.goto("/discover");
  await expect(page.getByText("Connected for read-only browsing")).toBeVisible();
  await expect(page.getByText("Search for a dish or restaurant to see live Swiggy listings.")).toBeVisible();
  expect(searches).toHaveLength(0);

  await page.getByRole("searchbox", { name: "Search live Swiggy restaurants" }).fill("biryani");
  await page.getByRole("button", { name: "Search", exact: true }).click();

  await expect.poll(() => searches.length).toBe(1);
  expect(searches[0].searchParams.get("query")).toBe("biryani");
  await expect(page.getByText("Swiggy returned no restaurants for this search near Main Campus.")).toBeVisible();
});
