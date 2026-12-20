import { describe, expect, it } from "vitest";
import { parsePreferences } from "../../../src/lib/marketplace/preferences";
import { MarketplaceError } from "../../../src/lib/marketplace/errors";
import { getSupabaseConfig } from "../../../src/lib/supabase/config";

describe("parsePreferences", () => {
  const valid = { campusId: "quad-demo-campus", hubId: "gate-2", dietary: "vegan", budgetPaise: 15000 };

  it("accepts listed options and nulls", () => {
    expect(parsePreferences(valid)).toEqual(valid);
    expect(parsePreferences({ ...valid, dietary: null, budgetPaise: null })).toMatchObject({
      dietary: null,
      budgetPaise: null,
    });
  });

  it.each([
    { ...valid, dietary: "non-vegetarian" },
    { ...valid, dietary: "keto" },
    { ...valid, budgetPaise: 12345 },
    { ...valid, budgetPaise: -15000 },
    { ...valid, budgetPaise: "15000" },
    { ...valid, hubId: "" },
    { ...valid, hubId: "../gate-2" },
    { campusId: "quad-demo-campus", hubId: "gate-2" },
    { ...valid, userId: "someone-else" },
    null,
  ])("rejects %j", (body) => {
    expect(() => parsePreferences(body)).toThrow(MarketplaceError);
  });
});

describe("getSupabaseConfig", () => {
  it("returns null unless both public settings are present and valid", () => {
    expect(getSupabaseConfig({})).toBeNull();
    expect(
      getSupabaseConfig({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }),
    ).toBeNull();
    expect(
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "not a url",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "key",
      }),
    ).toBeNull();
    expect(
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "javascript:alert(1)",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "key",
      }),
    ).toBeNull();
  });

  it("reads trimmed settings", () => {
    expect(
      getSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: " http://127.0.0.1:54321 ",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: " sb_publishable_x ",
      }),
    ).toEqual({ url: "http://127.0.0.1:54321", publishableKey: "sb_publishable_x" });
  });
});
