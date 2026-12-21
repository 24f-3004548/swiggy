import { describe, expect, it, vi } from "vitest";
import { RateLimiter } from "../../../src/lib/food-guide/provider";
import { composeReply } from "../../../src/lib/sarvam/adapter";
import { getSarvamConfig, sarvamPost } from "../../../src/lib/sarvam/client";

/** Sarvam client behaviour with a mocked fetch. No live Sarvam calls are made. */

const config = { apiKey: "sk_test" };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const status = (code: number) => new Response("{}", { status: code });

describe("sarvamPost", () => {
  it("retries once on 429 or 5xx, then succeeds", async () => {
    for (const code of [429, 500, 503]) {
      const fetchMock = vi.fn().mockResolvedValueOnce(status(code)).mockResolvedValueOnce(ok({ fine: true }));
      await expect(
        sarvamPost(config, "/v1/chat/completions", {}, { fetch: fetchMock, limiter: new RateLimiter(10, 60_000) }),
      ).resolves.toEqual({ fine: true });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it.each([
    [403, "unauthorized"],
    [401, "unauthorized"],
    [402, "quota"],
    [400, "invalid_response"],
  ])("does not retry %i (%s)", async (code, kind) => {
    const fetchMock = vi.fn().mockResolvedValue(status(code));
    await expect(
      sarvamPost(config, "/v1/chat/completions", {}, { fetch: fetchMock, limiter: new RateLimiter(10, 60_000) }),
    ).rejects.toMatchObject({ kind });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after the bounded attempts", async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(503));
    await expect(
      sarvamPost(config, "/v1/chat/completions", {}, { fetch: fetchMock, limiter: new RateLimiter(10, 60_000) }),
    ).rejects.toMatchObject({ kind: "server" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats an aborted request as a timeout", async () => {
    const fetchMock = vi.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "TimeoutError" }));
    await expect(
      sarvamPost(config, "/v1/chat/completions", {}, { fetch: fetchMock, attempts: 1, limiter: new RateLimiter(10, 60_000) }),
    ).rejects.toMatchObject({ kind: "timeout" });
  });

  it("rate limits outbound calls before they leave the server", async () => {
    const limiter = new RateLimiter(1, 60_000);
    const fetchMock = vi.fn().mockResolvedValue(ok({}));
    await sarvamPost(config, "/v1/chat/completions", {}, { fetch: fetchMock, limiter });
    await expect(sarvamPost(config, "/v1/chat/completions", {}, { fetch: fetchMock, limiter })).rejects.toMatchObject({
      kind: "rate_limited",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads the key only from SARVAM_API_KEY", () => {
    expect(getSarvamConfig({})).toBeNull();
    expect(getSarvamConfig({ SARVAM_API_KEY: "  " })).toBeNull();
    expect(getSarvamConfig({ SARVAM_API_KEY: "sk_x" })).toEqual({ apiKey: "sk_x" });
  });
});

describe("composeReply", () => {
  const reply = (content: string) =>
    vi.fn().mockResolvedValue(ok({ choices: [{ message: { content } }] }));

  it("accepts a short reply without numbers", async () => {
    await expect(
      composeReply(config, "bhai kuch spicy", "facts", { fetch: reply("Yeh rahe kuch teekhe options, bhai!"), limiter: new RateLimiter(10, 60_000) }),
    ).resolves.toBe("Yeh rahe kuch teekhe options, bhai!");
  });

  it.each(["Only ₹99 today!", "Costs 150 rupees", "Rs deal", "Ok"])("rejects model text with prices or too short: %s", async (content) => {
    await expect(
      composeReply(config, "q", "facts", { fetch: reply(content), limiter: new RateLimiter(10, 60_000) }),
    ).resolves.toBeNull();
  });
});

describe("RateLimiter", () => {
  it("allows again after the window", () => {
    const limiter = new RateLimiter(2, 1000);
    expect([limiter.take("k", 0), limiter.take("k", 10), limiter.take("k", 20)]).toEqual([true, true, false]);
    expect(limiter.take("k", 1011)).toBe(true);
    expect(limiter.take("other", 20)).toBe(true);
  });
});
