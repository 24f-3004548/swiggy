import { TISS_HUB_IDS } from "../../../src/lib/demo/fixture";
import { describe, expect, it } from "vitest";
import {
  DEMO_ITEMS,
  DEMO_RESTAURANTS,
  getDemoCatalog,
} from "../../../src/lib/marketplace/demo-catalog";
import { SPICY_PANEER_RICE_BOWL } from "../../../src/lib/demo/fixture";
import { publicIdSchema } from "../../../src/lib/marketplace/cart";

describe("demo catalog", () => {
  it("keeps the Gate 2 paneer bowl example unchanged", () => {
    const catalog = getDemoCatalog("gate-2");
    const bowl = catalog?.items.find((item) => item.id === "spicy-paneer-rice-bowl");
    expect(bowl).toEqual({ ...SPICY_PANEER_RICE_BOWL, available: true });
    expect(bowl).toMatchObject({ pricePaise: 12900, packagingPaise: 500, taxPaise: 600 });
  });

  it("offers competing restaurants, several cuisines and an unavailable item at Gate 2", () => {
    const catalog = getDemoCatalog("gate-2")!;
    expect(catalog.restaurants.length).toBeGreaterThanOrEqual(2);
    expect(new Set(catalog.restaurants.flatMap((r) => r.cuisines)).size).toBeGreaterThanOrEqual(4);
    expect(catalog.items.some((item) => !item.available)).toBe(true);
    expect(new Set(catalog.items.map((item) => item.dietary))).toEqual(
      new Set(["vegetarian", "eggetarian", "vegan", "jain", "non-vegetarian"]),
    );
  });

  it("keeps Hostel B empty", () => {
    expect(getDemoCatalog("hostel-b")).toEqual({ restaurants: [], items: [] });
  });

  it("returns undefined for unknown hubs", () => {
    expect(getDemoCatalog("gate-9")).toBeUndefined();
    expect(getDemoCatalog("")).toBeUndefined();
  });

  it("uses unique, URL-safe IDs and integer paise", () => {
    const ids = [...DEMO_RESTAURANTS.map((r) => r.id), ...DEMO_ITEMS.map((i) => i.id)];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(publicIdSchema.safeParse(id).success).toBe(true);
    for (const item of DEMO_ITEMS) {
      for (const paise of [item.pricePaise, item.packagingPaise, item.taxPaise]) {
        expect(Number.isSafeInteger(paise) && paise >= 0).toBe(true);
      }
      expect(DEMO_RESTAURANTS.some((r) => r.id === item.restaurantId)).toBe(true);
    }
  });

  it("returns a fresh copy each call", () => {
    const first = getDemoCatalog("gate-2")!;
    first.items[0].pricePaise = 1;
    first.restaurants[0].hubIds = [];
    const second = getDemoCatalog("gate-2")!;
    expect(second.items[0].pricePaise).toBe(12900);
    expect(second.restaurants[0].hubIds).toEqual(["gate-2", ...TISS_HUB_IDS]);
  });
});
