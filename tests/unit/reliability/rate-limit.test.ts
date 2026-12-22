import { describe, expect, it, vi } from "vitest";
import { RateLimiter } from "../../../src/lib/food-guide/provider";
import { anonymousKey, clientAddress, takeLimit } from "../../../src/lib/operations/rate-limit";

/** Shared limiter behaviour with a fake database client. The SQL counter is tested in pgTAP. */

const SECRET = "s".repeat(40);

function db(result: { data: unknown; error: unknown }) {
  return { rpc: vi.fn(async () => result) } as never as Parameters<typeof takeLimit>[0]["supabase"] & {
    rpc: ReturnType<typeof vi.fn>;
  };
}

const base = { scope: "food_guide", limit: 2, windowSeconds: 60, address: "203.0.113.7" };

describe("takeLimit", () => {
  it("counts signed-in callers in the database by account, never by a client key", async () => {
    const supabase = db({ data: { allowed: false }, error: null });
    const allowed = await takeLimit({ ...base, supabase, userId: "u1", fallback: new RateLimiter(5, 60_000), env: {} });
    expect(allowed).toBe(false);
    expect(supabase!.rpc).toHaveBeenCalledWith("take_rate_limit", {
      p_scope: "food_guide", p_key: null, p_limit: 2, p_window_seconds: 60,
    });
  });

  it("keys signed-out callers by an HMAC of the address, never the raw address", async () => {
    const supabase = db({ data: { allowed: true }, error: null });
    await takeLimit({ ...base, supabase, userId: null, fallback: new RateLimiter(5, 60_000), env: { RATE_LIMIT_SECRET: SECRET } });
    const params = (supabase!.rpc.mock.calls[0] as unknown[])[1] as { p_key: string };
    expect(params.p_key).toMatch(/^[0-9a-f]{64}$/);
    expect(params.p_key).toBe(anonymousKey(SECRET, "food_guide", base.address));
    expect(JSON.stringify(supabase!.rpc.mock.calls)).not.toContain(base.address);
  });

  it("uses the per-instance limiter without a secret for signed-out callers", async () => {
    const supabase = db({ data: { allowed: true }, error: null });
    const fallback = new RateLimiter(1, 60_000);
    expect(await takeLimit({ ...base, supabase, userId: null, fallback, env: {} })).toBe(true);
    expect(await takeLimit({ ...base, supabase, userId: null, fallback, env: {} })).toBe(false);
    expect(supabase!.rpc).not.toHaveBeenCalled();
  });

  it("falls back to the per-instance limiter when the database call fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const supabase = db({ data: null, error: { code: "PGRST202" } });
    const fallback = new RateLimiter(1, 60_000);
    expect(await takeLimit({ ...base, supabase, userId: "u1", fallback, env: {} })).toBe(true);
    expect(await takeLimit({ ...base, supabase, userId: "u1", fallback, env: {} })).toBe(false);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("u1");
    warn.mockRestore();
  });

  it("ignores a short secret", async () => {
    const supabase = db({ data: { allowed: true }, error: null });
    await takeLimit({ ...base, supabase, userId: null, fallback: new RateLimiter(5, 60_000), env: { RATE_LIMIT_SECRET: "short" } });
    expect(supabase!.rpc).not.toHaveBeenCalled();
  });

  it("reads the first forwarded address", () => {
    const request = new Request("http://x.test", { headers: { "x-forwarded-for": "198.51.100.2, 10.0.0.1" } });
    expect(clientAddress(request)).toBe("198.51.100.2");
    expect(clientAddress(new Request("http://x.test"))).toBe("local");
  });
});
