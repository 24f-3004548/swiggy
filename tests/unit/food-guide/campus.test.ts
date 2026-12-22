import { describe, expect, it } from "vitest";
import { DEMO_CAMPUSES } from "../../../src/lib/demo/fixture";
import { mergeIntent, parseQuery, type CatalogVocabulary } from "../../../src/lib/food-guide/intent";
import { runFoodGuide } from "../../../src/lib/food-guide/orchestrator";
import { parseGuideRequest } from "../../../src/lib/food-guide/schemas";
import type { DemoPoolHint, GuideIntent, GuideResponse } from "../../../src/lib/food-guide/types";
import { DEMO_ITEM_DETAILS, DEMO_RESTAURANTS } from "../../../src/lib/marketplace/demo-catalog";

/** Campus and hub understanding for TISS Mumbai (Main and New Campus) plus the legacy demo campus. */

const vocabulary: CatalogVocabulary = {
  categories: [...new Set(Object.values(DEMO_ITEM_DETAILS).map((detail) => detail.category))],
  restaurants: DEMO_RESTAURANTS.map(({ id, name }) => ({ id, name })),
  hubs: DEMO_CAMPUSES.flatMap((campus) => campus.hubs.map(({ id, name }) => ({ id, name }))),
};

const parse = (query: string) => mergeIntent(null, parseQuery(query, vocabulary));

const NOW = new Date("2026-12-21T14:00:00.000Z");
const REQUEST_ID = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";

function ask(
  query: string,
  hubId: string,
  options: { previous?: GuideIntent | null; pools?: DemoPoolHint[] } = {},
): Promise<GuideResponse> {
  return runFoodGuide(
    {
      hubId,
      query,
      previous: options.previous ?? null,
      requestId: REQUEST_ID,
      demo: { pools: options.pools ?? [], cartRestaurantId: null },
    },
    { account: null, now: NOW, env: {} },
  );
}

const pool = (hubId: string, id = `pool-${hubId}`): DemoPoolHint => ({
  id,
  restaurantId: "midnight-biryani",
  hubId,
  status: "OPEN",
  participants: 3,
  capacity: 6,
  closesAt: "2026-12-21T14:10:00.000Z",
  joined: false,
});

describe("campus and hub parsing", () => {
  it.each([
    ["Main gate pe pizza", { campusId: null, hubId: null, mentionedHubIds: ["tiss-main-gate", "tiss-new-gate"] }],
    ["मेन गेट पे पिज़्ज़ा", { campusId: null, hubId: null, mentionedHubIds: ["tiss-main-gate", "tiss-new-gate"] }],
    [
      "Hostel 5 ke liye kuch 150 ke andar",
      { campusId: "tiss-new", hubId: "tiss-new-hostel-5", mentionedHubIds: ["tiss-new-hostel-5"], budgetPaise: 15000 },
    ],
    [
      "Quadrangle ke paas chai",
      { campusId: "tiss-main", hubId: "tiss-main-quadrangle", categories: ["Beverages"], mealTime: "breakfast" },
    ],
    ["Hostel 3 ke paas kuch spicy bata", { campusId: "tiss-main", hubId: "tiss-main-hostel-3", spicy: true }],
    ["New Campus mein 150 ke andar", { campusId: "tiss-new", hubId: null, mentionedHubIds: [], budgetPaise: 15000 }],
    ["Amphitheatre ke liye koi pool hai?", { campusId: "tiss-new", hubId: "tiss-new-amphitheatre", poolOnly: true }],
    ["naoroji campus amphi", { campusId: "tiss-new", hubId: "tiss-new-amphitheatre" }],
    ["old campus back gate", { campusId: "tiss-main", hubId: "tiss-main-back-gate" }],
    ["purana campus pichla gate", { campusId: "tiss-main", hubId: "tiss-main-back-gate" }],
    ["peeche wala gate", { campusId: "tiss-main", hubId: "tiss-main-back-gate" }],
    ["TISS mein biryani", { campusId: null, hubId: null, mentionedHubIds: [], categories: ["Biryani"] }],
    ["हॉस्टल ५ के लिए खाना", { campusId: "tiss-new", hubId: "tiss-new-hostel-5" }],
    ["gate 2 biryani", { campusId: "quad-demo-campus", hubId: "gate-2", categories: ["Biryani"], budgetPaise: null }],
    ["deliver to hostel b lobby", { hubId: "hostel-b" }],
    ["new campus main gate", { campusId: "tiss-new", hubId: "tiss-new-gate", mentionedHubIds: ["tiss-new-gate"] }],
    ["main campus gate", { campusId: "tiss-main", hubId: "tiss-main-gate" }],
    ["annexe hostel 6", { campusId: "tiss-new", hubId: "tiss-new-hostel-6" }],
    ["h4 momos", { campusId: "tiss-main", hubId: "tiss-main-hostel-4", categories: ["Momos"] }],
    ["hostel no 2", { campusId: "tiss-main", hubId: "tiss-main-hostel-2" }],
    ["hostel number 1", { campusId: "tiss-main", hubId: "tiss-main-hostel-1" }],
    ["teesra hostel", { campusId: "tiss-main", hubId: "tiss-main-hostel-3" }],
    ["quad ke paas momos", { campusId: "tiss-main", hubId: "tiss-main-quadrangle" }],
  ] as const)("%s", (query, expected) => {
    expect(parse(query)).toMatchObject(expected);
  });

  it("does not read the app name as the Quadrangle", () => {
    expect(parse("quad app pe biryani")).toMatchObject({ hubId: null, mentionedHubIds: [], campusId: null });
    expect(parse("swiggy quad pe biryani")).toMatchObject({ hubId: null, mentionedHubIds: [], campusId: null });
  });

  it("reads TISS alone as nothing", () => {
    expect(parseQuery("TISS", vocabulary).empty).toBe(true);
  });

  it("does not read a restaurant name as a meal time", () => {
    expect(parse("Midnight Biryani")).toMatchObject({ restaurantIds: ["midnight-biryani"], mealTime: null });
  });
});

describe("meal times and scheduling", () => {
  it.each([
    ["Lunch break ke liye kuch schedule karna hai", "lunch", true],
    ["subah ka nashta", "breakfast", false],
    ["dinner plan karna hai", "dinner", true],
    ["raat ka khana", "dinner", false],
    ["रात का खाना", "dinner", false],
    ["late night maggi", "late", false],
    ["raat ko 2 baje kuch", "late", false],
    ["dopahar ke liye pehle se book karo", "lunch", true],
    ["lunch slot", "lunch", true],
    ["baad mein order karna hai", null, true],
  ] as const)("%s → %s, schedule %s", (query, mealTime, wantsSchedule) => {
    expect(parse(query)).toMatchObject({ mealTime, wantsSchedule });
  });

  it("keeps chai as a Beverages category as well as a breakfast time", () => {
    expect(parse("chai")).toMatchObject({ categories: ["Beverages"], mealTime: "breakfast" });
  });
});

describe("follow-ups keep campus context", () => {
  it("keeps the named campus and hub through refinements", () => {
    const first = parse("Hostel 5 ke liye kuch 150 ke andar");
    const veg = mergeIntent(first, parseQuery("Make it vegetarian", vocabulary));
    expect(veg).toMatchObject({ campusId: "tiss-new", hubId: "tiss-new-hostel-5", dietary: "vegetarian", budgetPaise: 15000 });
  });

  it("answers an ambiguous Main Gate with a campus", () => {
    const first = parse("Main gate pe biryani");
    expect(mergeIntent(first, parseQuery("New Campus", vocabulary))).toMatchObject({
      campusId: "tiss-new",
      hubId: "tiss-new-gate",
      mentionedHubIds: ["tiss-new-gate"],
      categories: ["Biryani"],
    });
  });

  it("drops a hub from another campus when a new campus is named", () => {
    const first = parse("Quadrangle ke paas chai");
    expect(mergeIntent(first, parseQuery("new campus", vocabulary))).toMatchObject({
      campusId: "tiss-new",
      hubId: null,
      mentionedHubIds: [],
    });
  });

  it("accepts intents from clients that predate campus fields", () => {
    const legacy = {
      budgetPaise: 15000, dietary: null, categories: [], restaurantIds: [], terms: [], spicy: true,
      highProtein: false, filling: false, poolOnly: false, zeroDelivery: false, groupSize: null, hubId: null, sort: "best",
    };
    const request = parseGuideRequest({ hubId: "gate-2", query: "veg", previous: legacy, requestId: REQUEST_ID });
    expect(request.previous).toMatchObject({ campusId: null, mentionedHubIds: [], mealTime: null, wantsSchedule: false });
  });
});

describe("engine: never moves the student silently", () => {
  it("asks which Main Gate from a non-TISS hub and keeps results at that hub", async () => {
    const response = await ask("Main gate pe pizza", "gate-2");
    expect(response.hubAmbiguity).toEqual({
      label: "Main Gate",
      options: [
        { hubId: "tiss-main-gate", campusId: "tiss-main", label: "Main Campus · Main Gate" },
        { hubId: "tiss-new-gate", campusId: "tiss-new", label: "New Campus · Main Gate" },
      ],
    });
    expect(response.clarification).toContain("Main Campus · Main Gate or New Campus · Main Gate?");
    expect(response.campusMismatch).toBeNull();
    expect(response.intent.hubId).toBeNull();
    expect(response.message).toContain("at Gate 2");
    expect(response.followUps).toEqual([
      { label: "Main Campus · Main Gate", query: "Main Campus" },
      { label: "New Campus · Main Gate", query: "New Campus" },
    ]);
    // The follow-up answer resolves the gate, and then asks before switching campus.
    const answered = await ask(response.followUps[1].query, "gate-2", { previous: response.intent });
    expect(answered.hubAmbiguity).toBeNull();
    expect(answered.intent).toMatchObject({ hubId: "tiss-new-gate", campusId: "tiss-new" });
    expect(answered.campusMismatch).toEqual({
      mentionedCampusId: "tiss-new",
      mentionedHubId: "tiss-new-gate",
      currentCampusId: "quad-demo-campus",
    });
  });

  it("resolves Main Gate to the current TISS campus", async () => {
    const response = await ask("Main gate pe pizza", "tiss-main-quadrangle");
    expect(response.hubAmbiguity).toBeNull();
    expect(response.campusMismatch).toBeNull();
    expect(response.intent).toMatchObject({ hubId: "tiss-main-gate", campusId: "tiss-main", mentionedHubIds: ["tiss-main-gate"] });
    expect(response.message).toMatch(/^Showing meals for Main Campus · Main Gate\./);
    expect(response.understood.at(-1)).toBe("Main Campus · Main Gate");

    const fromNew = await ask("main gate", "tiss-new-hostel-5");
    expect(fromNew.intent.hubId).toBe("tiss-new-gate");
  });

  it("flags another campus and keeps results at the current hub", async () => {
    const response = await ask("Hostel 5 ke liye kuch 150 ke andar", "tiss-main-gate");
    expect(response.campusMismatch).toEqual({
      mentionedCampusId: "tiss-new",
      mentionedHubId: "tiss-new-hostel-5",
      currentCampusId: "tiss-main",
    });
    expect(response.clarification).toBe(
      "You're ordering for Main Campus · Main Gate. Switch to New Campus · Hostel 5 to see meals there?",
    );
    expect(response.message).toContain("at Main Campus · Main Gate");
    expect(response.message).not.toMatch(/^Showing meals for/);
    expect(response.understood).toEqual(["Under ₹150", "New Campus · Hostel 5", "Main Campus · Main Gate"]);
  });

  it("flags a campus named without a hub", async () => {
    const response = await ask("New Campus mein 150 ke andar", "tiss-main-hostel-1");
    expect(response.campusMismatch).toEqual({ mentionedCampusId: "tiss-new", mentionedHubId: null, currentCampusId: "tiss-main" });
    expect(response.understood).toContain("New Campus");

    const same = await ask("New Campus mein 150 ke andar", "tiss-new-hostel-6");
    expect(same.campusMismatch).toBeNull();
    expect(same.message).toContain("at New Campus · Hostel 6");
  });

  it("moves results to a named hub on the same campus and says so", async () => {
    const response = await ask("Quadrangle ke paas chai", "tiss-main-gate");
    expect(response.campusMismatch).toBeNull();
    expect(response.message).toMatch(/^Showing meals for Main Campus · Quadrangle\./);
    expect(response.understood).toEqual(["Beverages", "Breakfast", "Main Campus · Quadrangle"]);
    expect(response.results.map((result) => result.category)).toContain("Beverages");
  });

  it("keeps pools hub-specific and never pools across the two Main Gates", async () => {
    const pools = [pool("tiss-new-amphitheatre"), pool("tiss-new-gate"), pool("tiss-main-gate", "main-gate-pool")];
    const amphi = await ask("Amphitheatre ke liye koi pool hai?", "tiss-new-hostel-5", { pools });
    expect(amphi.intent).toMatchObject({ poolOnly: true, hubId: "tiss-new-amphitheatre" });
    expect(amphi.results.length).toBeGreaterThan(0);
    for (const result of amphi.results) expect(result.pool?.poolId).toBe("pool-tiss-new-amphitheatre");

    const gate = await ask("main gate pool", "tiss-main-quadrangle", { pools: [pool("tiss-new-gate")] });
    expect(gate.intent.hubId).toBe("tiss-main-gate");
    expect(gate.results).toEqual([]);
  });

  it("treats TISS alone as no campus", async () => {
    const response = await ask("TISS mein biryani", "gate-2");
    expect(response.intent.campusId).toBeNull();
    expect(response.campusMismatch).toBeNull();
    expect(response.hubAmbiguity).toBeNull();
    expect(response.understood).toEqual(["Biryani", "Gate 2"]);
  });

  it("keeps legacy hubs working", async () => {
    const response = await ask("gate 2 biryani", "hostel-b");
    expect(response.intent.hubId).toBe("gate-2");
    expect(response.campusMismatch).toBeNull();
    expect(response.message).toMatch(/^Showing meals for Gate 2\./);
  });

  it("shows meal time and scheduling chips", async () => {
    const response = await ask("Lunch break ke liye kuch schedule karna hai", "tiss-main-gate");
    expect(response.intent).toMatchObject({ mealTime: "lunch", wantsSchedule: true });
    expect(response.understood).toEqual(["Lunch", "Schedule ahead", "Main Campus · Main Gate"]);
  });

  it("keeps the campus question through a follow-up refinement", async () => {
    const first = await ask("Hostel 5 ke liye kuch 150 ke andar", "tiss-main-gate");
    const veg = await ask("Make it vegetarian", "tiss-main-gate", { previous: first.intent });
    expect(veg.intent).toMatchObject({ campusId: "tiss-new", hubId: "tiss-new-hostel-5", dietary: "vegetarian" });
    expect(veg.campusMismatch).toMatchObject({ mentionedHubId: "tiss-new-hostel-5" });
    // After the UI switches the student to Hostel 5, the same intent applies there.
    const switched = await ask("Make it vegetarian", "tiss-new-hostel-5", { previous: first.intent });
    expect(switched.campusMismatch).toBeNull();
    expect(switched.message).toContain("at New Campus · Hostel 5");
  });

  it("is deterministic", async () => {
    const strip = ({ queryId: _id, ...rest }: GuideResponse) => (void _id, rest);
    for (const query of ["Main gate pe pizza", "हॉस्टल ५ के लिए खाना", "naoroji campus amphi"]) {
      expect(strip(await ask(query, "gate-2"))).toEqual(strip(await ask(query, "gate-2")));
    }
  });
});
