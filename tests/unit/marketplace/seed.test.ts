import { describe, expect, it } from "vitest";
import { buildCatalogSeedSql, text } from "../../../src/lib/marketplace/seed-sql";

describe("supabase/seed.sql", () => {
  it("matches the demo catalog", async () => {
    await expect(buildCatalogSeedSql()).toMatchFileSnapshot("../../../supabase/seed.sql");
  });

  it("doubles single quotes in text literals", () => {
    expect(text("Night Owl's")).toBe("'Night Owl''s'");
    expect(text("'; drop table carts; --")).toBe("'''; drop table carts; --'");
  });
});
