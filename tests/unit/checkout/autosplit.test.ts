import { describe, expect, it } from "vitest";
import {
  allocate,
  autoSplit,
  offerDiscount,
  type AutoSplitInput,
  type PricedLine,
} from "../../../src/lib/checkout/autosplit";
import { getDeliveryFeePerStudent } from "../../../src/lib/pricing";

const PANEER: PricedLine = {
  itemId: "spicy-paneer-rice-bowl",
  name: "Spicy Paneer Rice Bowl",
  quantity: 2,
  unitPricePaise: 12900,
  unitPackagingPaise: 500,
  unitTaxPaise: 600,
};
const VEG: PricedLine = {
  itemId: "veg-dum-biryani",
  name: "Veg Dum Biryani",
  quantity: 1,
  unitPricePaise: 14900,
  unitPackagingPaise: 500,
  unitTaxPaise: 700,
};
const CHICKEN: PricedLine = {
  itemId: "chicken-dum-biryani",
  name: "Chicken Dum Biryani",
  quantity: 1,
  unitPricePaise: 18900,
  unitPackagingPaise: 500,
  unitTaxPaise: 900,
};

/** The same two-student checkout asserted in supabase/tests/database/checkout.test.sql. */
function gate2(overrides: Partial<AutoSplitInput> = {}): AutoSplitInput {
  return {
    mode: "ITEMIZED",
    participants: [
      { id: "a", lines: [PANEER] },
      { id: "b", lines: [CHICKEN, VEG] },
    ],
    sharedDishes: [],
    discountPaise: 5000,
    deliveryFeePerStudentPaise: getDeliveryFeePerStudent(2),
    ...overrides,
  };
}

const totalOf = (result: ReturnType<typeof autoSplit>, id: string) => result.shares[id].totalPaise;

describe("allocate", () => {
  it("splits exactly and gives leftover paise to the largest remainders", () => {
    const result = allocate(100, [
      { id: "x", weight: 1 },
      { id: "y", weight: 1 },
      { id: "z", weight: 1 },
    ]);
    expect([...result.values()].map((r) => r.share)).toEqual([34, 33, 33]);
    expect(result.get("x")?.bumped).toBe(true);
  });

  it("breaks ties by ascending ID regardless of input order", () => {
    const a = allocate(1, [
      { id: "b", weight: 1 },
      { id: "a", weight: 1 },
    ]);
    expect(a.get("a")?.share).toBe(1);
    expect(a.get("b")?.share).toBe(0);
  });

  it("prefers the larger remainder over the smaller ID", () => {
    // 10 × 1/3 = 3.33 and 10 × 2/3 = 6.67: the leftover paisa goes to "z".
    const result = allocate(10, [
      { id: "a", weight: 1 },
      { id: "z", weight: 2 },
    ]);
    expect(result.get("a")?.share).toBe(3);
    expect(result.get("z")?.share).toBe(7);
  });

  it("handles zero and very large amounts exactly", () => {
    expect(allocate(0, [{ id: "a", weight: 3 }]).get("a")?.share).toBe(0);
    const big = allocate(Number.MAX_SAFE_INTEGER, [
      { id: "a", weight: 3 },
      { id: "b", weight: 7 },
    ]);
    expect((big.get("a")?.share ?? 0) + (big.get("b")?.share ?? 0)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([
    [-1, [{ id: "a", weight: 1 }]],
    [1.5, [{ id: "a", weight: 1 }]],
    [10, []],
    [10, [{ id: "a", weight: 0 }]],
    [10, [{ id: "a", weight: -2 }]],
  ])("rejects amount %s with weights %j", (amount, weights) => {
    expect(() => allocate(amount, weights)).toThrow(RangeError);
  });
});

describe("autoSplit itemized", () => {
  it("matches the database for the Gate 2 checkout", () => {
    const result = autoSplit(gate2());
    expect(result.shares.a).toMatchObject({
      itemsPaise: 25800,
      sharedPaise: 0,
      discountPaise: 2164,
      packagingPaise: 1000,
      taxPaise: 1200,
      deliveryPaise: 2000,
      roundingPaise: 0,
      totalPaise: 27836,
    });
    expect(result.shares.b).toMatchObject({ discountPaise: 2836, roundingPaise: 1, totalPaise: 35564 });
    expect(result.orderTotalPaise).toBe(63400);
  });

  it("splits a shared dish by claimed portions", () => {
    const result = autoSplit(
      gate2({
        participants: [
          { id: "a", lines: [PANEER] },
          { id: "b", lines: [VEG] },
        ],
        sharedDishes: [{ ...CHICKEN, portions: { a: 1, b: 1 } }],
      }),
    );
    expect(result.shares.a).toMatchObject({
      itemsPaise: 25800,
      sharedPaise: 9450,
      discountPaise: 2957,
      packagingPaise: 1250,
      taxPaise: 1650,
      totalPaise: 37193,
    });
    expect(totalOf(result, "b")).toBe(26207);
    expect(result.shares.a.lines).toEqual([
      { itemId: PANEER.itemId, name: PANEER.name, quantity: 2, kind: "OWN", portions: null, totalPortions: null, amountPaise: 25800 },
      { itemId: CHICKEN.itemId, name: CHICKEN.name, quantity: 1, kind: "SHARED", portions: 1, totalPortions: 2, amountPaise: 9450 },
    ]);
  });

  it("weights shared dishes by unequal portions and reconciles odd paise", () => {
    const dish = { ...VEG, unitPricePaise: 10001, unitPackagingPaise: 1, unitTaxPaise: 1, portions: { a: 2, b: 1 } };
    const result = autoSplit(gate2({ participants: [{ id: "a", lines: [] }, { id: "b", lines: [] }], sharedDishes: [dish], discountPaise: 0 }));
    // 10001 × 2/3 = 6667.33, 10001 × 1/3 = 3333.67 → the leftover paisa goes to b.
    expect(result.shares.a.sharedPaise).toBe(6667);
    expect(result.shares.b.sharedPaise).toBe(3334);
    expect(result.shares.a.sharedPaise + result.shares.b.sharedPaise).toBe(10001);
  });

  it("charges a participant with no items only their delivery share", () => {
    const result = autoSplit(gate2({ participants: [{ id: "a", lines: [PANEER] }, { id: "b", lines: [] }] }));
    expect(result.shares.b).toMatchObject({ itemsPaise: 0, discountPaise: 0, totalPaise: 2000 });
  });

  it("rejects a discount larger than the food subtotal", () => {
    expect(() => autoSplit(gate2({ discountPaise: 1_000_000 }))).toThrow(RangeError);
  });
});

describe("autoSplit equal", () => {
  it("divides the Gate 2 order evenly", () => {
    const result = autoSplit(gate2({ mode: "EQUAL" }));
    expect(totalOf(result, "a")).toBe(31700);
    expect(totalOf(result, "b")).toBe(31700);
  });

  it("keeps components exact and totals within one paisa", () => {
    const result = autoSplit({
      mode: "EQUAL",
      participants: [
        { id: "p1", lines: [{ ...PANEER, quantity: 1, unitPricePaise: 1001 }] },
        { id: "p2", lines: [] },
        { id: "p3", lines: [{ ...VEG, unitTaxPaise: 7 }] },
      ],
      sharedDishes: [],
      discountPaise: 11,
      deliveryFeePerStudentPaise: getDeliveryFeePerStudent(3),
    });
    const shares = Object.values(result.shares);
    const totals = shares.map((share) => share.totalPaise);
    expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(1);
    expect(totals.reduce((a, b) => a + b, 0)).toBe(result.orderTotalPaise);
    for (const key of ["itemsPaise", "packagingPaise", "taxPaise", "deliveryPaise", "discountPaise"] as const) {
      expect(shares.reduce((sum, share) => sum + share[key], 0)).toBe(
        key === "itemsPaise" ? result.totals.itemsPaise + result.totals.sharedPaise : result.totals[key],
      );
    }
    expect(shares.map((share) => share.roundingPaise).sort()).toEqual([0, 0, 1]);
  });
});

describe("invariants on random checkouts", () => {
  // Deterministic pseudo-random generator so failures are reproducible.
  function rng(seed: number) {
    return (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % (max + 1);
    };
  }

  it("never goes negative and always sums exactly", () => {
    const next = rng(42);
    for (let run = 0; run < 500; run++) {
      const n = 1 + next(5);
      const ids = Array.from({ length: n }, (_, i) => `p${next(9)}${i}`);
      const line = (i: number): PricedLine => ({
        itemId: `item-${i}`,
        name: `Item ${i}`,
        quantity: 1 + next(4),
        unitPricePaise: next(30000),
        unitPackagingPaise: next(800),
        unitTaxPaise: next(1500),
      });
      let item = 0;
      const participants = ids.map((id) => ({ id, lines: Array.from({ length: next(3) }, () => line(item++)) }));
      const sharedDishes = Array.from({ length: next(2) }, () => ({
        ...line(item++),
        portions: Object.fromEntries(ids.map((id, i) => [id, i === 0 ? 1 + next(3) : next(3)])),
      }));
      const probe = autoSplit({ mode: "ITEMIZED", participants, sharedDishes, discountPaise: 0, deliveryFeePerStudentPaise: 0 });
      const food = probe.totals.itemsPaise + probe.totals.sharedPaise;
      const input: AutoSplitInput = {
        mode: next(1) ? "EQUAL" : "ITEMIZED",
        participants,
        sharedDishes,
        discountPaise: Math.min(next(6000), food),
        deliveryFeePerStudentPaise: getDeliveryFeePerStudent(n),
      };
      const result = autoSplit(input);
      const shares = Object.values(result.shares);
      expect(shares.reduce((sum, share) => sum + share.totalPaise, 0)).toBe(result.orderTotalPaise);
      for (const share of shares) {
        for (const value of Object.values(share)) {
          if (typeof value === "number") expect(value).toBeGreaterThanOrEqual(0);
        }
        expect(share.totalPaise).toBe(
          share.itemsPaise + share.sharedPaise + share.packagingPaise + share.taxPaise + share.deliveryPaise - share.discountPaise,
        );
      }
      if (input.mode === "EQUAL") {
        const totals = shares.map((share) => share.totalPaise);
        expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("does not depend on the order participants are listed in", () => {
    const input = gate2({ sharedDishes: [{ ...VEG, itemId: "x", portions: { a: 1, b: 2 } }] });
    const reversed = { ...input, participants: [...input.participants].reverse() };
    expect(autoSplit(reversed).shares).toEqual(autoSplit(input).shares);
  });
});

describe("offerDiscount", () => {
  it("applies the simulated offer from its threshold", () => {
    expect(offerDiscount("midnight-biryani", 39999)).toBeNull();
    expect(offerDiscount("midnight-biryani", 40000)).toEqual({
      label: "Simulated offer: ₹50 off pool orders from ₹400",
      discountPaise: 5000,
    });
    expect(offerDiscount("green-tiffin", 100000)).toBeNull();
  });
});
