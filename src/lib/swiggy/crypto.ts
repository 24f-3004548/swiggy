/**
 * Server-side sealing for Swiggy credentials and the short-lived OAuth state
 * cookie. AES-256-GCM with SWIGGY_TOKEN_KEY (base64 of exactly 32 bytes).
 * Output is base64(iv[12] || ciphertext || tag[16]). A purpose string is bound
 * as additional authenticated data, so a sealed state cookie can never be
 * opened as a token blob or the other way round.
 */
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const TOKEN_KEY_MISSING = "SWIGGY_TOKEN_KEY is not configured";

const IV_BYTES = 12;
const TAG_BYTES = 16;
const TOKENS_AAD = Buffer.from("quad-swiggy-tokens-v1");
const STATE_AAD = Buffer.from("quad-swiggy-oauth-state-v1");

export const OAUTH_COOKIE = "quad_swiggy_oauth";
export const OAUTH_COOKIE_PATH = "/api/swiggy";
export const OAUTH_STATE_MAX_AGE_SECONDS = 600;

/** The 32-byte key, or null when it is missing or malformed. */
export function getTokenKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env.SWIGGY_TOKEN_KEY?.trim();
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

function seal(key: Buffer, aad: Buffer, plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64");
}

/** Null when the blob is malformed, tampered with or sealed with another key or purpose. */
function open(key: Buffer, aad: Buffer, sealed: string): string | null {
  try {
    const raw = Buffer.from(sealed, "base64");
    if (raw.length < IV_BYTES + TAG_BYTES + 1) return null;
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(raw.length - TAG_BYTES);
    const body = raw.subarray(IV_BYTES, raw.length - TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export type SwiggyTokens = { accessToken: string; refreshToken: string | null };

const tokensSchema = z.object({
  accessToken: z.string().min(1).max(4096),
  refreshToken: z.string().min(1).max(4096).nullable(),
});

export function sealTokens(key: Buffer, tokens: SwiggyTokens): string {
  return seal(key, TOKENS_AAD, JSON.stringify(tokensSchema.parse(tokens)));
}

export function openTokens(key: Buffer, sealed: string): SwiggyTokens | null {
  const text = open(key, TOKENS_AAD, sealed);
  if (text === null) return null;
  try {
    const parsed = tokensSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type OAuthState = {
  state: string;
  codeVerifier: string;
  returnTo: string;
  clientId: string;
  redirectUri: string;
  userId: string;
  /** Epoch milliseconds. */
  createdAt: number;
};

const stateSchema = z.object({
  state: z.string().min(16).max(200),
  codeVerifier: z.string().min(43).max(128),
  returnTo: z.string().min(1).max(512),
  clientId: z.string().min(1).max(200),
  redirectUri: z.string().min(1).max(512),
  userId: z.string().min(1).max(100),
  createdAt: z.number().int().nonnegative(),
});

export function sealOAuthState(key: Buffer, state: OAuthState): string {
  return seal(key, STATE_AAD, JSON.stringify(stateSchema.parse(state)));
}

export function openOAuthState(key: Buffer, sealed: string): OAuthState | null {
  const text = open(key, STATE_AAD, sealed);
  if (text === null) return null;
  try {
    const parsed = stateSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Cookie attributes for the OAuth state cookie. */
export function oauthCookieOptions(maxAge = OAUTH_STATE_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: OAUTH_COOKIE_PATH,
    maxAge,
  };
}

export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) {
    // Compare against itself so the timing does not reveal where they differ.
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export type StateRejection = "missing" | "invalid" | "state_mismatch" | "user_mismatch" | "expired" | "reused";

// States already used on this server instance, kept until they would expire anyway.
const consumed = new Map<string, number>();

/**
 * Validates the sealed state cookie against the callback's `state` and the
 * signed-in Quad user. Each state is accepted once.
 */
export function consumeOAuthState(
  key: Buffer,
  sealed: string | undefined,
  expected: { state: string | null; userId: string; now?: number },
): { ok: true; value: OAuthState } | { ok: false; reason: StateRejection } {
  const now = expected.now ?? Date.now();
  for (const [value, expiresAt] of consumed) if (expiresAt <= now) consumed.delete(value);
  if (!sealed) return { ok: false, reason: "missing" };
  const value = openOAuthState(key, sealed);
  if (!value) return { ok: false, reason: "invalid" };
  if (!expected.state || !constantTimeEqual(value.state, expected.state)) return { ok: false, reason: "state_mismatch" };
  if (!constantTimeEqual(value.userId, expected.userId)) return { ok: false, reason: "user_mismatch" };
  const age = now - value.createdAt;
  if (age < 0 || age > OAUTH_STATE_MAX_AGE_SECONDS * 1000) return { ok: false, reason: "expired" };
  if (consumed.has(value.state)) return { ok: false, reason: "reused" };
  consumed.set(value.state, value.createdAt + OAUTH_STATE_MAX_AGE_SECONDS * 1000);
  if (consumed.size > 10_000) consumed.clear();
  return { ok: true, value };
}
