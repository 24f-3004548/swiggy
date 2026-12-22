import { describe, expect, it, vi } from "vitest";
import { DEFAULT_FEE_SCHEDULE, getDeliveryFeePerStudent } from "../../../src/lib/pricing";
import { hubFeeSchedule } from "../../../src/lib/pricing/campus-schedule";

/** Campus fee rules feed cart and pool estimates; the SQL side is covered in supabase/tests/database/tiss.test.sql. */

const client = (result: { data: unknown; error: unknown }) =>
  ({ rpc: vi.fn(async () => result) }) as never as Parameters<typeof hubFeeSchedule>[0] & { rpc: ReturnType<typeof vi.fn> };

describe("hubFeeSchedule", () => {
  it("uses the campus's active schedule", async () => {
    const supabase = client({ data: { schedulePaise: [3000, 1500, 500, 0], ruleId: "r", ruleVersion: 2, illustrative: true }, error: null });
    const schedule = await hubFeeSchedule(supabase, "tiss-new-gate");
    expect(supabase.rpc).toHaveBeenCalledWith("fee_schedule", { p_hub_id: "tiss-new-gate" });
    expect(schedule).toEqual([3000, 1500, 500, 0]);
    expect(getDeliveryFeePerStudent(3, schedule)).toBe(500);
  });

  it.each([
    ["a database error", { data: null, error: { code: "QA404" } }],
    ["an increasing schedule", { data: { schedulePaise: [1000, 2000, 0, 0] }, error: null }],
    ["a malformed response", { data: { schedulePaise: [1, 2] }, error: null }],
  ])("falls back to the illustrative default on %s", async (_label, result) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await hubFeeSchedule(client(result), "gate-2")).toEqual(DEFAULT_FEE_SCHEDULE);
    warn.mockRestore();
  });
});
