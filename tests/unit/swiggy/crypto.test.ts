import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  consumeOAuthState,
  getTokenKey,
  openOAuthState,
  openTokens,
  sealOAuthState,
  sealTokens,
  type OAuthState,
} from "../../../src/lib/swiggy/crypto";
import { ACCESS, KEY, KEY_B64, REFRESH, USER_ID } from "./helpers";

describe("token key", () => {
  it("needs base64 of exactly 32 bytes", () => {
    expect(getTokenKey({ SWIGGY_TOKEN_KEY: KEY_B64 })?.equals(KEY)).toBe(true);
    expect(getTokenKey({})).toBeNull();
    expect(getTokenKey({ SWIGGY_TOKEN_KEY: randomBytes(16).toString("base64") })).toBeNull();
    expect(getTokenKey({ SWIGGY_TOKEN_KEY: randomBytes(33).toString("base64") })).toBeNull();
    expect(getTokenKey({ SWIGGY_TOKEN_KEY: "not base64 at all!" })).toBeNull();
  });
});

describe("token sealing", () => {
  it("round-trips and never stores plaintext", () => {
    const sealed = sealTokens(KEY, { accessToken: ACCESS, refreshToken: REFRESH });
    expect(sealed).not.toContain(ACCESS);
    expect(Buffer.from(sealed, "base64").toString("utf8")).not.toContain(ACCESS);
    // iv(12) + ciphertext + tag(16)
    expect(Buffer.from(sealed, "base64").length).toBeGreaterThan(28);
    expect(openTokens(KEY, sealed)).toEqual({ accessToken: ACCESS, refreshToken: REFRESH });
    // Fresh IV each time.
    expect(sealTokens(KEY, { accessToken: ACCESS, refreshToken: REFRESH })).not.toBe(sealed);
  });

  it("detects tampering, a different key and a different purpose", () => {
    const sealed = sealTokens(KEY, { accessToken: ACCESS, refreshToken: null });
    const raw = Buffer.from(sealed, "base64");
    for (const index of [0, 13, raw.length - 1]) {
      const copy = Buffer.from(raw);
      copy[index] ^= 0x01;
      expect(openTokens(KEY, copy.toString("base64"))).toBeNull();
    }
    expect(openTokens(randomBytes(32), sealed)).toBeNull();
    expect(openTokens(KEY, "short")).toBeNull();
    expect(openOAuthState(KEY, sealed)).toBeNull();
  });
});

describe("OAuth state cookie", () => {
  const NOW = Date.parse("2026-12-22T10:00:00.000Z");
  const state = (overrides: Partial<OAuthState> = {}): OAuthState => ({
    state: randomBytes(32).toString("base64url"),
    codeVerifier: randomBytes(32).toString("base64url"),
    returnTo: "/discover",
    clientId: "client-1",
    redirectUri: "http://localhost:3000/api/swiggy/callback",
    userId: USER_ID,
    createdAt: NOW,
    ...overrides,
  });

  it("accepts the matching state for the same user once", () => {
    const value = state();
    const sealed = sealOAuthState(KEY, value);
    expect(consumeOAuthState(KEY, sealed, { state: value.state, userId: USER_ID, now: NOW + 1000 })).toEqual({ ok: true, value });
    expect(consumeOAuthState(KEY, sealed, { state: value.state, userId: USER_ID, now: NOW + 2000 })).toEqual({
      ok: false,
      reason: "reused",
    });
  });

  it.each([
    ["a wrong state", (v: OAuthState) => ({ state: `${v.state}x`, userId: USER_ID, now: NOW }), "state_mismatch"],
    ["a missing state", () => ({ state: null, userId: USER_ID, now: NOW }), "state_mismatch"],
    ["another Quad user", (v: OAuthState) => ({ state: v.state, userId: "b0000000-0000-4000-8000-00000000000b", now: NOW }), "user_mismatch"],
    ["an expired cookie", (v: OAuthState) => ({ state: v.state, userId: USER_ID, now: NOW + 10 * 60 * 1000 + 1 }), "expired"],
  ] as const)("rejects %s", (_label, expected, reason) => {
    const value = state();
    expect(consumeOAuthState(KEY, sealOAuthState(KEY, value), expected(value))).toEqual({ ok: false, reason });
  });

  it("rejects missing, forged and tampered cookies", () => {
    const value = state();
    expect(consumeOAuthState(KEY, undefined, { state: value.state, userId: USER_ID, now: NOW })).toEqual({ ok: false, reason: "missing" });
    const forged = sealOAuthState(randomBytes(32), value);
    expect(consumeOAuthState(KEY, forged, { state: value.state, userId: USER_ID, now: NOW })).toEqual({ ok: false, reason: "invalid" });
    const tokens = sealTokens(KEY, { accessToken: ACCESS, refreshToken: REFRESH });
    expect(consumeOAuthState(KEY, tokens, { state: value.state, userId: USER_ID, now: NOW })).toEqual({ ok: false, reason: "invalid" });
  });
});
