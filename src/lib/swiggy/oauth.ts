/**
 * OAuth 2.1 + PKCE (S256) against Swiggy's MCP authorization server:
 * metadata discovery, dynamic client registration (cached per redirect URI),
 * authorization URL, code exchange, refresh (rotating) and logout.
 *
 * Every request has an 8 s budget and is not retried; refresh tokens and
 * authorization codes are single-use, so a retry could burn them. Tokens,
 * codes and verifiers are never logged: failures are logged by kind and HTTP
 * status only.
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { getSwiggyMcpUrl, parseRetryAfter } from "@/lib/mcp/client";
import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { SwiggyRateLimitedError, unavailable } from "./errors";

type Env = Record<string, string | undefined>;

export const OAUTH_TIMEOUT_MS = 8000;
export const SWIGGY_SCOPE = "mcp:tools";
const SWIGGY_AUTH_HOST = "mcp.swiggy.com";
const METADATA_TTL_MS = 10 * 60 * 1000;

export type SwiggyOAuthFailure = "invalid_grant" | "rate_limited" | "unavailable";

/** A token-endpoint or registration failure. Never carries provider text, tokens or codes. */
export class SwiggyOAuthError extends Error {
  readonly kind: SwiggyOAuthFailure;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(kind: SwiggyOAuthFailure, status: number | null = null, retryAfterSeconds: number | null = null) {
    super(`swiggy oauth ${kind}${status === null ? "" : ` (${status})`}`);
    this.name = "SwiggyOAuthError";
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Converts an OAuth failure to the API error students see. */
export function toApiError(error: unknown): MarketplaceError {
  if (error instanceof MarketplaceError) return error;
  if (error instanceof SwiggyOAuthError && error.kind === "rate_limited") {
    return new SwiggyRateLimitedError(error.retryAfterSeconds);
  }
  return unavailable();
}

export function logOAuthFailure(step: string, error: unknown): void {
  if (error instanceof SwiggyOAuthError) {
    console.warn(`[swiggy-oauth] ${step} ${error.kind}${error.status === null ? "" : ` status=${error.status}`}`);
  } else if (error instanceof MarketplaceError) {
    console.warn(`[swiggy-oauth] ${step} ${error.code}`);
  } else {
    console.warn(`[swiggy-oauth] ${step} unexpected ${error instanceof Error ? error.name : "error"}`);
  }
}

// ---------------------------------------------------------------------------
// PKCE and state

export function base64url(bytes: Buffer): string {
  return bytes.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** RFC 7636 S256: BASE64URL(SHA256(ASCII(code_verifier))). */
export function challengeFor(verifier: string): string {
  return base64url(createHash("sha256").update(verifier, "ascii").digest());
}

/** 32 random bytes → a 43-character verifier, with its S256 challenge. */
export function createPkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: challengeFor(verifier) };
}

export function createState(): string {
  return base64url(randomBytes(32));
}

// ---------------------------------------------------------------------------
// Origins and redirect URI

function allowedOrigin(url: URL): boolean {
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

/**
 * The public origin of this deployment: QUAD_PUBLIC_ORIGIN when set,
 * otherwise the request's origin (keeping 127.0.0.1 when the browser used it).
 * Must be HTTPS or local HTTP; anything else makes Swiggy unavailable.
 */
export function publicOrigin(request: Request, env: Env = process.env): string {
  const configured = env.QUAD_PUBLIC_ORIGIN?.trim();
  let url: URL;
  try {
    if (configured) url = new URL(configured);
    else {
      url = new URL(request.url);
      const host = request.headers.get("host");
      if (url.hostname === "localhost" && host === url.host.replace("localhost", "127.0.0.1")) url.hostname = "127.0.0.1";
    }
  } catch {
    throw unavailable("Swiggy sign-in is not configured for this site.");
  }
  if (!allowedOrigin(url) || url.username || url.password) {
    throw unavailable("Swiggy sign-in needs this site to use HTTPS.");
  }
  return url.origin;
}

export function redirectUriFor(origin: string): string {
  return `${origin}/api/swiggy/callback`;
}

/**
 * A same-origin path to return to, or null. Rejects absolute and
 * protocol-relative URLs, backslashes and control characters.
 */
export function safeReturnTo(value: unknown, origin: string): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// HTTP

async function request(
  url: string,
  init: { method: "GET" | "POST"; body?: unknown; bearer?: string },
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OAUTH_TIMEOUT_MS);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;
  try {
    return await fetch(url, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
  } catch {
    throw new SwiggyOAuthError("unavailable");
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

const oauthErrorBody = z.object({ error: z.string().max(100) }).loose();

async function failFor(response: Response): Promise<never> {
  if (response.status === 429) {
    throw new SwiggyOAuthError("rate_limited", 429, parseRetryAfter(response.headers.get("retry-after")));
  }
  if (response.status === 400 || response.status === 401) {
    const body = oauthErrorBody.safeParse(await readJsonBody(response));
    if (body.success && body.data.error === "invalid_grant") throw new SwiggyOAuthError("invalid_grant", response.status);
  }
  throw new SwiggyOAuthError("unavailable", response.status);
}

// ---------------------------------------------------------------------------
// Metadata discovery

export type ServerMetadata = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  logoutEndpoint: string;
};

const metadataSchema = z
  .object({
    authorization_endpoint: z.string().max(500),
    token_endpoint: z.string().max(500),
    registration_endpoint: z.string().max(500).optional(),
    code_challenge_methods_supported: z.array(z.string()),
  })
  .loose();

const metadataCache = new Map<string, { value: ServerMetadata; expiresAt: number }>();

/** For tests. */
export function clearMetadataCache(): void {
  metadataCache.clear();
}

function trustedEndpoint(raw: string, mcpUrl: URL): string | null {
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
    if (url.protocol === "https:" && (url.hostname === SWIGGY_AUTH_HOST || url.hostname === mcpUrl.hostname)) {
      return url.toString();
    }
    // Local stub servers only, and only when SWIGGY_MCP_URL itself is local.
    const local = mcpUrl.hostname === "localhost" || mcpUrl.hostname === "127.0.0.1";
    if (local && url.protocol === "http:" && url.host === mcpUrl.host) return url.toString();
    return null;
  } catch {
    return null;
  }
}

/** Authorization-server metadata for the configured MCP server, validated and cached for 10 minutes. */
export async function fetchServerMetadata(env: Env = process.env, now = Date.now()): Promise<ServerMetadata> {
  const mcpUrl = getSwiggyMcpUrl(env);
  if (!mcpUrl) throw new SwiggyOAuthError("unavailable");
  const cached = metadataCache.get(mcpUrl.origin);
  if (cached && cached.expiresAt > now) return cached.value;

  const response = await request(`${mcpUrl.origin}/.well-known/oauth-authorization-server`, { method: "GET" });
  if (!response.ok) await failFor(response);
  const parsed = metadataSchema.safeParse(await readJsonBody(response));
  if (!parsed.success || !parsed.data.code_challenge_methods_supported.includes("S256")) {
    throw new SwiggyOAuthError("unavailable", response.status);
  }
  const authorizationEndpoint = trustedEndpoint(parsed.data.authorization_endpoint, mcpUrl);
  const tokenEndpoint = trustedEndpoint(parsed.data.token_endpoint, mcpUrl);
  const registrationEndpoint = parsed.data.registration_endpoint
    ? trustedEndpoint(parsed.data.registration_endpoint, mcpUrl)
    : null;
  if (!authorizationEndpoint || !tokenEndpoint || (parsed.data.registration_endpoint && !registrationEndpoint)) {
    throw new SwiggyOAuthError("unavailable", response.status);
  }
  const value: ServerMetadata = {
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    logoutEndpoint: new URL("/auth/logout", tokenEndpoint).toString(),
  };
  metadataCache.set(mcpUrl.origin, { value, expiresAt: now + METADATA_TTL_MS });
  return value;
}

// ---------------------------------------------------------------------------
// Client registration

const registrationSchema = z.object({ client_id: z.string().min(1).max(200) }).loose();

/**
 * The OAuth client id for this redirect URI. SWIGGY_CLIENT_ID wins; otherwise
 * the cached registration; otherwise a new dynamic registration (RFC 7591),
 * saved so the deployment registers once per redirect URI.
 */
export async function ensureClient(
  supabase: QuadSupabaseClient,
  metadata: ServerMetadata,
  redirectUri: string,
  env: Env = process.env,
): Promise<string> {
  const configured = env.SWIGGY_CLIENT_ID?.trim();
  if (configured) return configured;
  const cached = await callRpc<string | null>(supabase, "swiggy_client_for", { p_redirect_uri: redirectUri });
  if (typeof cached === "string" && cached.length > 0) return cached;
  if (!metadata.registrationEndpoint) throw new SwiggyOAuthError("unavailable");

  const response = await request(metadata.registrationEndpoint, {
    method: "POST",
    body: {
      client_name: "Swiggy Quad",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: SWIGGY_SCOPE,
    },
  });
  if (!response.ok) await failFor(response);
  const parsed = registrationSchema.safeParse(await readJsonBody(response));
  if (!parsed.success) throw new SwiggyOAuthError("unavailable", response.status);
  // Another request may have registered first; the stored id wins.
  const saved = await callRpc<string | null>(supabase, "swiggy_save_client", {
    p_redirect_uri: redirectUri,
    p_client_id: parsed.data.client_id,
  });
  return typeof saved === "string" && saved.length > 0 ? saved : parsed.data.client_id;
}

// ---------------------------------------------------------------------------
// Authorization and tokens

export function buildAuthorizeUrl(
  metadata: ServerMetadata,
  params: { clientId: string; redirectUri: string; challenge: string; state: string },
): string {
  const url = new URL(metadata.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("code_challenge", params.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", params.state);
  url.searchParams.set("scope", SWIGGY_SCOPE);
  return url.toString();
}

export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  /** ISO timestamps. */
  accessExpiresAt: string;
  refreshExpiresAt: string | null;
  scope: string;
};

const tokenSchema = z
  .object({
    access_token: z.string().min(1).max(4096),
    refresh_token: z.string().min(1).max(4096).optional(),
    token_type: z.string().refine((value) => value.toLowerCase() === "bearer"),
    expires_in: z.number().positive().max(60 * 60 * 24 * 365),
    scope: z.string().max(200).optional(),
    refresh_token_expires_in: z.number().positive().optional(),
    refresh_expires_in: z.number().positive().optional(),
  })
  .loose();

async function tokenRequest(metadata: ServerMetadata, body: Record<string, string>, now: number): Promise<TokenSet> {
  const response = await request(metadata.tokenEndpoint, { method: "POST", body });
  if (!response.ok) await failFor(response);
  const parsed = tokenSchema.safeParse(await readJsonBody(response));
  if (!parsed.success) throw new SwiggyOAuthError("unavailable", response.status);
  const refreshIn = parsed.data.refresh_token_expires_in ?? parsed.data.refresh_expires_in;
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token ?? null,
    accessExpiresAt: new Date(now + parsed.data.expires_in * 1000).toISOString(),
    refreshExpiresAt: refreshIn === undefined ? null : new Date(now + refreshIn * 1000).toISOString(),
    scope: parsed.data.scope ?? SWIGGY_SCOPE,
  };
}

/** Exchanges a single-use authorization code (valid for 120 s). */
export function exchangeCode(
  metadata: ServerMetadata,
  params: { code: string; codeVerifier: string; redirectUri: string; clientId: string },
  now = Date.now(),
): Promise<TokenSet> {
  return tokenRequest(
    metadata,
    {
      grant_type: "authorization_code",
      code: params.code,
      code_verifier: params.codeVerifier,
      redirect_uri: params.redirectUri,
      client_id: params.clientId,
    },
    now,
  );
}

/** Refreshes with a rotating refresh token; the response's new refresh token must be stored. */
export async function refreshTokens(
  metadata: ServerMetadata,
  params: { refreshToken: string; clientId: string },
  now = Date.now(),
): Promise<TokenSet> {
  const tokens = await tokenRequest(
    metadata,
    { grant_type: "refresh_token", refresh_token: params.refreshToken, client_id: params.clientId },
    now,
  );
  // Rotation: when Swiggy omits a new refresh token, the old one stays valid.
  return { ...tokens, refreshToken: tokens.refreshToken ?? params.refreshToken };
}

/** Best-effort sign-out at Swiggy. Never throws. */
export async function logout(
  metadata: ServerMetadata,
  params: { accessToken: string; refreshToken: string | null; clientId: string },
): Promise<boolean> {
  try {
    const body: Record<string, string> = { client_id: params.clientId };
    if (params.refreshToken) body.refresh_token = params.refreshToken;
    const response = await request(metadata.logoutEndpoint, { method: "POST", body, bearer: params.accessToken });
    if (!response.ok) logOAuthFailure("logout", new SwiggyOAuthError("unavailable", response.status));
    return response.ok;
  } catch (error) {
    logOAuthFailure("logout", error);
    return false;
  }
}
