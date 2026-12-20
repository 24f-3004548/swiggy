import { describe, expect, it } from "vitest";
import {
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
  parseCartUpdate,
  quoteCart,
  resolveCartRestaurant,
} from "../../../src/lib/marketplace/cart";
import { DEMO_ITEMS } from "../../../src/lib/marketplace/demo-catalog";
import { MarketplaceError } from "../../../src/lib/marketplace/errors";

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof MarketplaceError) return error.code;
    throw error;
  }
  return undefined;
}

describe("parseCartUpdate", () => {
  const valid = { hubId: "gate-2", version: 0, lines: [{ itemId: "masala-dosa", quantity: 2 }] };

  it("accepts a complete, well-formed update", () => {
    expect(parseCartUpdate(valid)).toEqual(valid);
    expect(parseCartUpdate({ ...valid, lines: [] })).toEqual({ ...valid, lines: [] });
  });

  it.each([
    ["missing body", undefined],
    ["array body", []],
    ["missing version", { hubId: "gate-2", lines: [] }],
    ["negative version", { ...valid, version: -1 }],
    ["fractional version", { ...valid, version: 1.5 }],
    ["string version", { ...valid, version: "1" }],
    ["bad hub id", { ...valid, hubId: "Gate 2" }],
    ["zero quantity", { ...valid, lines: [{ itemId: "masala-dosa", quantity: 0 }] }],
    ["negative quantity", { ...valid, lines: [{ itemId: "masala-dosa", quantity: -2 }] }],
    ["fractional quantity", { ...valid, lines: [{ itemId: "masala-dosa", quantity: 1.5 }] }],
    ["string quantity", { ...valid, lines: [{ itemId: "masala-dosa", quantity: "2" }] }],
    ["too many", { ...valid, lines: [{ itemId: "masala-dosa", quantity: MAX_LINE_QUANTITY + 1 }] }],
    [
      "duplicate items",
      {
        ...valid,
        lines: [
          { itemId: "masala-dosa", quantity: 1 },
          { itemId: "masala-dosa", quantity: 1 },
        ],
      },
    ],
    [
      "too many lines",
      {
        ...valid,
        lines: Array.from({ length: MAX_CART_LINES + 1 }, (_, i) => ({ itemId: `item-${i}`, quantity: 1 })),
      },
    ],
  ])("rejects %s", (_label, body) => {
    expect(codeOf(() => parseCartUpdate(body))).toBe("invalid_request");
  });

  it("rejects client-submitted prices on lines and on the cart", () => {
    expect(
      codeOf(() =>
        parseCartUpdate({ ...valid, lines: [{ itemId: "masala-dosa", quantity: 1, pricePaise: 1 }] }),
      ),
    ).toBe("invalid_request");
    expect(codeOf(() => parseCartUpdate({ ...valid, quote: { totalPaise: 1 } }))).toBe(
      "invalid_request",
    );
  });
});

describe("resolveCartRestaurant", () => {
  const served = new Set(["midnight-biryani", "campus-dosa-co", "night-owl-rolls", "green-tiffin"]);

  it("returns null for an empty cart and the restaurant otherwise", () => {
    expect(resolveCartRestaurant([], DEMO_ITEMS, served)).toBeNull();
    expect(
      resolveCartRestaurant(
        [
          { itemId: "masala-dosa", quantity: 1 },
          { itemId: "ghee-podi-idli", quantity: 2 },
        ],
        DEMO_ITEMS,
        served,
      ),
    ).toBe("campus-dosa-co");
  });

  it("rejects unknown, unavailable, unserved and mixed-restaurant lines", () => {
    expect(codeOf(() => resolveCartRestaurant([{ itemId: "nope", quantity: 1 }], DEMO_ITEMS, served))).toBe(
      "unknown_item",
    );
    expect(
      codeOf(() => resolveCartRestaurant([{ itemId: "mutton-biryani", quantity: 1 }], DEMO_ITEMS, served)),
    ).toBe("item_unavailable");
    expect(
      codeOf(() => resolveCartRestaurant([{ itemId: "masala-dosa", quantity: 1 }], DEMO_ITEMS, new Set())),
    ).toBe("hub_not_served");
    expect(
      codeOf(() =>
        resolveCartRestaurant(
          [
            { itemId: "masala-dosa", quantity: 1 },
            { itemId: "spicy-paneer-rice-bowl", quantity: 1 },
          ],
          DEMO_ITEMS,
          served,
        ),
      ),
    ).toBe("mixed_restaurants");
  });
});

describe("quoteCart", () => {
  it("returns null for an empty cart", () => {
    expect(quoteCart([], DEMO_ITEMS)).toBeNull();
  });

  it("quotes one paneer bowl as a solo order with ₹40 delivery", () => {
    expect(quoteCart([{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }], DEMO_ITEMS)).toEqual({
      participants: 1,
      subtotalPaise: 12900,
      packagingPaise: 500,
      taxPaise: 600,
      discountPaise: 0,
      deliveryFeePaise: 4000,
      totalPaise: 18000,
    });
  });

  it("multiplies item charges by quantity and adds delivery once", () => {
    const quote = quoteCart(
      [
        { itemId: "masala-dosa", quantity: 2 },
        { itemId: "ghee-podi-idli", quantity: 3 },
      ],
      DEMO_ITEMS,
    );
    expect(quote).toMatchObject({
      subtotalPaise: 2 * 8900 + 3 * 6900,
      packagingPaise: 2 * 300 + 3 * 300,
      taxPaise: 2 * 450 + 3 * 350,
      deliveryFeePaise: 4000,
      totalPaise: 38500 + 1500 + 1950 + 4000,
    });
  });

  it("uses trusted prices, not anything carried on the line", () => {
    const tampered = [{ itemId: "masala-dosa", quantity: 1, pricePaise: 1 }];
    expect(quoteCart(tampered, DEMO_ITEMS)?.subtotalPaise).toBe(8900);
  });

  it("throws when a price is missing or the total overflows", () => {
    expect(() => quoteCart([{ itemId: "ghost", quantity: 1 }], DEMO_ITEMS)).toThrow(RangeError);
    const huge = [{ id: "x", pricePaise: Number.MAX_SAFE_INTEGER, packagingPaise: 0, taxPaise: 0 }];
    expect(() => quoteCart([{ itemId: "x", quantity: 2 }], huge)).toThrow(RangeError);
  });
});
