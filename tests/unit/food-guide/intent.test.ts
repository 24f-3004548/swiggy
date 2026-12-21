import { describe, expect, it } from "vitest";
import {
  DEFAULT_INTENT,
  mergeIntent,
  normalizeQuery,
  parseQuery,
  type CatalogVocabulary,
} from "../../../src/lib/food-guide/intent";

const vocabulary: CatalogVocabulary = {
  categories: [
    "Biryani", "Rice bowls", "South Indian", "Rolls", "Healthy", "Salads", "Momos", "Chinese",
    "Beverages", "Snacks", "Desserts", "Thali", "North Indian",
  ],
  restaurants: [
    { id: "midnight-biryani", name: "Midnight Biryani" },
    { id: "momo-junction", name: "Momo Junction" },
    { id: "campus-dosa-co", name: "Campus Dosa Co." },
  ],
  hubs: [
    { id: "gate-2", name: "Gate 2" },
    { id: "hostel-b", name: "Hostel B Lobby" },
  ],
};

const parse = (query: string) => parseQuery(query, vocabulary).set;

describe("normalizeQuery", () => {
  it("lowercases, maps Devanagari digits and words, and turns ₹ into a currency token", () => {
    expect(normalizeQuery("₹१५० के अंदर तीखा")).toBe(" rs 150 ke andar teekha ");
    expect(normalizeQuery("High-Protein, NEAR Gate-2!")).toBe(" high protein near gate 2 ");
    expect(normalizeQuery("Rs. 1,200/-")).toBe(" rs 1200 rs ");
  });
});

describe("budget", () => {
  it.each([
    ["under ₹150", 15000],
    ["Find vegetarian food under ₹200", 20000],
    ["Bhai 150 ke andar kuch spicy bata", 15000],
    ["200 se kam", 20000],
    ["max 120 rs", 12000],
    ["budget 99", 9900],
    ["Rs 175 only", 17500],
    ["upto 250 rupees", 25000],
    ["120 tak kuch bhi", 12000],
    ["dedh sau ke andar", 15000],
    ["do sau tak", 20000],
    ["१०० रुपये के अंदर", 10000],
    ["below 1,000", 100000],
  ])("reads %s as %i paise", (query, paise) => {
    expect(parse(query).budgetPaise).toBe(paise);
  });

  it.each(["2 plates of momos", "order for 4 people", "gate 2 biryani", "under 5", "99999 rs"])(
    "ignores numbers that are not budgets: %s",
    (query) => {
      expect(parse(query).budgetPaise).toBeUndefined();
    },
  );

  it("takes the tighter of two budgets", () => {
    expect(parse("under 200, ideally 150 rs").budgetPaise).toBe(15000);
  });
});

describe("dietary", () => {
  it.each([
    ["Find vegetarian food", "vegetarian"],
    ["kuch veg bata", "vegetarian"],
    ["shakahari khana", "vegetarian"],
    ["शाकाहारी", "vegetarian"],
    ["pure veg only", "vegetarian"],
    ["no meat please", "vegetarian"],
    ["jain food", "jain"],
    ["vegan bowl", "vegan"],
    ["eggetarian options", "eggetarian"],
  ])("%s → %s", (query, dietary) => {
    expect(parse(query).dietary).toBe(dietary);
  });

  it("does not read non-veg as vegetarian", () => {
    expect(parse("non veg biryani").dietary).toBeNull();
    expect(parse("non-veg").dietary).toBeNull();
  });
});

describe("spice, filling and protein", () => {
  it.each(["spicy", "teekha", "kuch tikha", "मसालेदार", "mirchi wala", "chatpata"])("%s is spicy", (query) => {
    expect(parse(query).spicy).toBe(true);
  });

  it.each(["not spicy", "kam teekha", "mild please", "bina mirchi", "no spice"])("%s is not spicy", (query) => {
    expect(parse(query).spicy).toBe(false);
  });

  it("reads filling and protein cues", () => {
    expect(parse("something filling").filling).toBe(true);
    expect(parse("pet bhar ke khana").filling).toBe(true);
    expect(parse("bahut bhookh lagi hai").filling).toBe(true);
    expect(parse("high protein near gate 2").highProtein).toBe(true);
    expect(parse("post gym meal").highProtein).toBe(true);
  });
});

describe("categories, dishes, restaurants and hubs", () => {
  it("maps cravings to catalog categories", () => {
    expect(parse("momos ya rolls").categories).toEqual(["Momos", "Rolls"]);
    expect(parse("chai aur samosa").categories).toEqual(["Beverages", "Snacks"]);
    expect(parse("kuch meetha").categories).toEqual(["Desserts"]);
    expect(parse("dosa or idli").categories).toEqual(["South Indian"]);
  });

  it("drops categories the catalog does not have", () => {
    expect(parseQuery("pizza", { ...vocabulary, categories: [] }).set.categories).toBeUndefined();
  });

  it("collects dish words", () => {
    expect(parse("paneer or anda").terms).toEqual(["paneer", "egg"]);
  });

  it("matches restaurant and hub names", () => {
    expect(parse("anything from momo junction").restaurantIds).toEqual(["momo-junction"]);
    expect(parse("something near Gate 2").hubId).toBe("gate-2");
    expect(parse("deliver to hostel b lobby").hubId).toBe("hostel-b");
  });
});

describe("pools, groups and sorting", () => {
  it("reads pool and zero-delivery requests", () => {
    expect(parse("Find a pool with free delivery")).toMatchObject({ poolOnly: true, zeroDelivery: true });
    expect(parse("Find me a pool with zero delivery")).toMatchObject({ poolOnly: true, zeroDelivery: true });
    expect(parse("share delivery with someone")).toMatchObject({ poolOnly: true });
    expect(parse("share delivery with someone").zeroDelivery).toBeUndefined();
  });

  it("reads group sizes", () => {
    expect(parse("What can I order with my roommate?").groupSize).toBe(2);
    expect(parse("with 3 friends").groupSize).toBe(4);
    expect(parse("for 5 people").groupSize).toBe(5);
    expect(parse("teen log").groupSize).toBe(3);
  });

  it("reads cheaper requests", () => {
    expect(parse("Show cheaper options").sort).toBe("cheapest");
    expect(parse("kuch sasta").sort).toBe("cheapest");
  });
});

describe("follow-ups", () => {
  const first = mergeIntent(null, parseQuery("Show vegetarian meals under ₹200 spicy", vocabulary));

  it("keeps previous filters and adds new ones", () => {
    const cheaper = mergeIntent(first, parseQuery("Show cheaper options", vocabulary));
    expect(cheaper).toMatchObject({ budgetPaise: 20000, dietary: "vegetarian", spicy: true, sort: "cheapest" });
  });

  it("overrides only what the follow-up mentions", () => {
    expect(mergeIntent(first, parseQuery("make it not spicy", vocabulary))).toMatchObject({
      spicy: false,
      dietary: "vegetarian",
      budgetPaise: 20000,
    });
    expect(mergeIntent(first, parseQuery("under 300", vocabulary)).budgetPaise).toBe(30000);
  });

  it("applies a vegetarian refinement to an earlier search", () => {
    const earlier = mergeIntent(null, parseQuery("biryani under 250", vocabulary));
    expect(mergeIntent(earlier, parseQuery("Make it vegetarian", vocabulary))).toMatchObject({
      categories: ["Biryani"],
      dietary: "vegetarian",
      budgetPaise: 25000,
    });
  });

  it("starts over on request", () => {
    expect(mergeIntent(first, parseQuery("start over", vocabulary))).toEqual(DEFAULT_INTENT);
  });

  it("zero delivery always implies pools only", () => {
    expect(mergeIntent(null, { set: { zeroDelivery: true }, reset: false, empty: false }).poolOnly).toBe(true);
  });

  it("marks queries with nothing understood", () => {
    expect(parseQuery("hello there", vocabulary).empty).toBe(true);
    expect(parseQuery("start over", vocabulary).empty).toBe(false);
  });
});
