import { describe, expect, it } from "vitest";
import { DEMO_ITEMS, DEMO_RESTAURANTS, getDemoCatalog } from "../../../src/lib/marketplace/demo-catalog";
import { DEMO_CAMPUSES, TISS_HUB_IDS } from "../../../src/lib/demo/fixture";
import { getDeliveryFeePerStudent } from "../../../src/lib/pricing";
import {
  DEMO_FEE_LADDER_PAISE,
  DEMO_POOL_SPECS,
  DEMO_ROUTINE_SPECS,
  DEMO_STORAGE_PREFIX,
  PRESERVED_ON_RESET,
  TISS_QUICK_DEMO,
  buildTissDemoScenario,
} from "../../../src/lib/demo/tiss-scenario";

describe("TISS Quick Demo defaults", () => {
  it("starts at TISS Main Campus · Main Gate with the agreed preferences", () => {
    expect(TISS_QUICK_DEMO).toMatchObject({
      institutionId: "tiss-mumbai",
      campusId: "tiss-main",
      hubId: "tiss-main-gate",
      displayName: "Demo Student",
      budgetPaise: 15000,
      dietary: null,
      language: "en",
      theme: "system",
    });
    const campus = DEMO_CAMPUSES.find((c) => c.id === TISS_QUICK_DEMO.campusId)!;
    expect(campus.hubs.some((hub) => hub.id === TISS_QUICK_DEMO.hubId)).toBe(true);
  });

  it("uses the existing 8 restaurants and 30 items, all served at the default hub", () => {
    expect(TISS_QUICK_DEMO.restaurantIds).toHaveLength(8);
    expect(DEMO_ITEMS).toHaveLength(TISS_QUICK_DEMO.itemCount);
    const catalog = getDemoCatalog(TISS_QUICK_DEMO.hubId)!;
    expect(catalog.restaurants.map((r) => r.id).sort()).toEqual([...TISS_QUICK_DEMO.restaurantIds].sort());
  });

  it("keeps the signature fee ladder", () => {
    expect([1, 2, 3, 4].map((n) => getDeliveryFeePerStudent(n))).toEqual([...DEMO_FEE_LADDER_PAISE]);
  });

  it("resets only demo keys and keeps viewer preferences", () => {
    expect(DEMO_STORAGE_PREFIX).toBe("quad:demo-");
    expect(PRESERVED_ON_RESET.every((key) => !key.startsWith(DEMO_STORAGE_PREFIX))).toBe(true);
    expect(PRESERVED_ON_RESET).toContain("quad:theme");
  });
});

describe("buildTissDemoScenario", () => {
  const now = new Date("2026-12-22T07:30:00Z");

  it("is deterministic and anchored to now (no stale calendar dates)", () => {
    expect(buildTissDemoScenario(now)).toEqual(buildTissDemoScenario(now));
    const later = buildTissDemoScenario(new Date(now.getTime() + 86_400_000));
    expect(Date.parse(later.pools[0].closesAt) - Date.parse(later.startedAt)).toBe(DEMO_POOL_SPECS[0].closesInMinutes * 60_000);
    for (const pool of buildTissDemoScenario(now).pools) expect(Date.parse(pool.closesAt)).toBeGreaterThan(now.getTime());
  });

  it("places the six pools at TISS hubs with restaurants that serve them, across both campuses", () => {
    const scenario = buildTissDemoScenario(now);
    expect(scenario.pools.map((p) => [p.hubId, p.participants])).toEqual([
      ["tiss-main-gate", 3], ["tiss-main-quadrangle", 2], ["tiss-main-hostel-3", 1],
      ["tiss-new-gate", 2], ["tiss-new-amphitheatre", 3], ["tiss-new-hostel-5", 2],
    ]);
    for (const pool of scenario.pools) {
      expect(TISS_HUB_IDS).toContain(pool.hubId);
      expect(pool.simulated).toBe(true);
      expect(pool.participants).toBeLessThan(pool.capacity);
      expect(DEMO_RESTAURANTS.find((r) => r.id === pool.restaurantId)?.hubIds).toContain(pool.hubId);
    }
    expect(new Set(scenario.pools.map((p) => p.id)).size).toBe(6);
  });

  it("keeps the two Main Gates as different pool destinations", () => {
    const gates = buildTissDemoScenario(now).pools.filter((p) => p.hubId.endsWith("-gate"));
    expect(gates.map((p) => p.hubId).sort()).toEqual(["tiss-main-gate", "tiss-new-gate"]);
  });

  it("routines use served restaurants and illustrative times", () => {
    for (const routine of DEMO_ROUTINE_SPECS) {
      expect(routine.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(DEMO_RESTAURANTS.find((r) => r.id === routine.restaurantId)?.hubIds).toContain(routine.hubId);
    }
  });
});
