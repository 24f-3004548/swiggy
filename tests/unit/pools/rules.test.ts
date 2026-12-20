import { describe, expect, it } from "vitest";
import { canJoin, settleStatus, withFees, type PoolState } from "../../../src/lib/pools/rules";
import { parsePoolChange, parsePoolCreate, parsePoolId } from "../../../src/lib/pools/schemas";
import { MarketplaceError } from "../../../src/lib/marketplace/errors";

const NOW = new Date("2026-12-21T10:00:00.000Z");
const LATER = "2026-12-21T10:05:00.000Z";
const EARLIER = "2026-12-21T09:59:59.000Z";

function pool(overrides: Partial<PoolState> = {}): PoolState {
  return {
    id: "6f1d1b8e-3c4a-4a51-9a0e-1d2b3c4d5e6f",
    restaurantId: "midnight-biryani",
    hubId: "gate-2",
    status: "OPEN",
    closesAt: LATER,
    capacity: 4,
    participants: 2,
    joined: false,
    version: 3,
    ...overrides,
  };
}

const freeViewer = { otherActivePoolId: null, cartRestaurantId: null };

describe("settleStatus", () => {
  it("keeps open pools open before the deadline", () => {
    expect(settleStatus(pool(), NOW)).toBe("OPEN");
  });

  it("locks pools of two or more at the deadline and expires smaller ones", () => {
    expect(settleStatus(pool({ closesAt: EARLIER, participants: 2 }), NOW)).toBe("LOCKED");
    expect(settleStatus(pool({ closesAt: EARLIER, participants: 8 }), NOW)).toBe("LOCKED");
    expect(settleStatus(pool({ closesAt: EARLIER, participants: 1 }), NOW)).toBe("EXPIRED");
    expect(settleStatus(pool({ closesAt: NOW.toISOString(), participants: 1 }), NOW)).toBe("EXPIRED");
  });

  it("never changes terminal states", () => {
    for (const status of ["LOCKED", "EXPIRED", "CANCELLED"] as const) {
      expect(settleStatus(pool({ status, closesAt: EARLIER }), NOW)).toBe(status);
    }
  });
});

describe("canJoin", () => {
  it("allows a non-member with a compatible or empty cart and no other pool", () => {
    expect(canJoin(pool(), freeViewer, NOW)).toBe(true);
    expect(canJoin(pool(), { ...freeViewer, cartRestaurantId: "midnight-biryani" }, NOW)).toBe(true);
  });

  it.each([
    ["already joined", pool({ joined: true }), freeViewer],
    ["full", pool({ participants: 4 }), freeViewer],
    ["past deadline", pool({ closesAt: EARLIER }), freeViewer],
    ["locked", pool({ status: "LOCKED" }), freeViewer],
    ["cancelled", pool({ status: "CANCELLED", participants: 0 }), freeViewer],
    ["in another pool", pool(), { ...freeViewer, otherActivePoolId: "x" }],
    ["other restaurant in cart", pool(), { ...freeViewer, cartRestaurantId: "campus-dosa-co" }],
  ])("rejects when %s", (_label, state, viewer) => {
    expect(canJoin(state, viewer, NOW)).toBe(false);
  });
});

describe("withFees", () => {
  it("matches the acceptance scenario: ₹20 each for two, ₹40 for one", () => {
    expect(withFees(pool({ participants: 2, joined: true }), false).deliveryFeePaise).toBe(2000);
    expect(withFees(pool({ participants: 1, joined: true }), false).deliveryFeePaise).toBe(4000);
  });

  it("projects the fee for one more member only when joinable", () => {
    expect(withFees(pool({ participants: 3 }), true)).toMatchObject({
      deliveryFeePaise: 1000,
      projectedFeePaise: 0,
    });
    expect(withFees(pool({ participants: 3 }), false).projectedFeePaise).toBeNull();
  });

  it("keeps the four-or-more fee for larger pools", () => {
    expect(withFees(pool({ participants: 7, capacity: 8 }), true)).toMatchObject({
      deliveryFeePaise: 0,
      projectedFeePaise: 0,
    });
  });

  it("has no price for zero participants or ended pools", () => {
    expect(withFees(pool({ status: "CANCELLED", participants: 0 }), false).deliveryFeePaise).toBeNull();
    expect(withFees(pool({ status: "EXPIRED", participants: 1 }), false).deliveryFeePaise).toBeNull();
    expect(withFees(pool({ status: "LOCKED", participants: 3 }), false).deliveryFeePaise).toBe(1000);
  });

  it("returns a fresh object with integer paise", () => {
    const state = pool();
    const result = withFees(state, true);
    expect(result).not.toBe(state);
    expect(Number.isSafeInteger(result.deliveryFeePaise)).toBe(true);
    expect(Number.isSafeInteger(result.projectedFeePaise)).toBe(true);
  });
});

describe("pool input validation", () => {
  const requestId = "0b7f2c3e-8d4a-4f6b-9c1d-2e3f4a5b6c7d";
  const create = { restaurantId: "midnight-biryani", hubId: "gate-2", capacity: 4, durationMinutes: 10, requestId };

  it("accepts valid creates and changes", () => {
    expect(parsePoolCreate(create)).toEqual(create);
    expect(parsePoolChange({ version: 1, requestId })).toEqual({ version: 1, requestId });
    expect(parsePoolId(requestId)).toBe(requestId);
  });

  it.each([
    { ...create, capacity: 1 },
    { ...create, capacity: 9 },
    { ...create, capacity: 2.5 },
    { ...create, durationMinutes: 7 },
    { ...create, durationMinutes: "10" },
    { ...create, requestId: "not-a-uuid" },
    { ...create, hubId: "Gate 2" },
    { ...create, participants: 4 },
    { ...create, deliveryFeePaise: 0 },
    { ...create, closesAt: "2030-01-01T00:00:00Z" },
  ])("rejects create %j", (body) => {
    expect(() => parsePoolCreate(body)).toThrow(MarketplaceError);
  });

  it.each([
    { version: 0, requestId },
    { version: 1.5, requestId },
    { version: 1 },
    { version: 1, requestId, userId: "someone" },
    null,
  ])("rejects change %j", (body) => {
    expect(() => parsePoolChange(body)).toThrow(MarketplaceError);
  });

  it("treats malformed pool IDs as unknown pools", () => {
    expect(() => parsePoolId("../etc")).toThrow(expect.objectContaining({ code: "unknown_pool" }));
  });
});
