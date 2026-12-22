/**
 * The signed-in student's Swiggy connection: load and decrypt, proactive
 * refresh (≤60 s left) guarded by the row version, expiry on invalid_grant or
 * revocation, and the status shown in the app. All storage goes through the
 * owner-only RPCs in supabase/migrations/20261222085705_swiggy_connections.sql.
 */
import { z } from "zod";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { getSwiggyMcpUrl } from "@/lib/mcp/client";
import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import { TOKEN_KEY_MISSING, getTokenKey, openTokens, sealTokens, type SwiggyTokens } from "./crypto";
import { SwiggyRateLimitedError, expired, notConnected, unavailable } from "./errors";
import { SwiggyOAuthError, fetchServerMetadata, logOAuthFailure, refreshTokens, type TokenSet } from "./oauth";
import type { SwiggyStatus } from "./types";

type Env = Record<string, string | undefined>;

export const REFRESH_WINDOW_MS = 60_000;
const MCP_URL_INVALID = "SWIGGY_MCP_URL is not an allowed Swiggy MCP endpoint";

const rowSchema = z.object({
  tokenCiphertext: z.string(),
  accessExpiresAt: z.string(),
  refreshExpiresAt: z.string().nullable(),
  scope: z.string(),
  clientId: z.string(),
  connectedAt: z.string().nullable().optional(),
  version: z.number().int().positive(),
});

export type ConnectionRow = z.infer<typeof rowSchema>;

export type Connection = {
  tokens: SwiggyTokens;
  accessExpiresAt: string;
  refreshExpiresAt: string | null;
  scope: string;
  clientId: string;
  version: number;
};

/** Why live Swiggy cannot work on this deployment, or null when it is configured. */
export function configProblem(env: Env = process.env): string | null {
  if (!getTokenKey(env)) return TOKEN_KEY_MISSING;
  if (!getSwiggyMcpUrl(env)) return MCP_URL_INVALID;
  return null;
}

function requireKey(env: Env): Buffer {
  const problem = configProblem(env);
  const key = getTokenKey(env);
  if (problem || !key) throw unavailable("Live Swiggy listings aren't set up on this site yet.");
  return key;
}

export async function readConnectionRow(supabase: QuadSupabaseClient): Promise<ConnectionRow | null> {
  const data = await callRpc<unknown>(supabase, "swiggy_get_connection", {});
  if (data === null || data === undefined) return null;
  const parsed = rowSchema.safeParse(data);
  if (!parsed.success) {
    console.error("[swiggy] connection row has an unexpected shape");
    throw unavailable();
  }
  return parsed.data;
}

function decrypt(key: Buffer, row: ConnectionRow): Connection | null {
  const tokens = openTokens(key, row.tokenCiphertext);
  if (!tokens) return null;
  return {
    tokens,
    accessExpiresAt: row.accessExpiresAt,
    refreshExpiresAt: row.refreshExpiresAt,
    scope: row.scope,
    clientId: row.clientId,
    version: row.version,
  };
}

export async function deleteConnection(supabase: QuadSupabaseClient): Promise<void> {
  await callRpc<null>(supabase, "swiggy_delete_connection", {});
}

/** Stores tokens. `expectedVersion` null creates or replaces after a fresh authorization. */
export async function saveConnection(
  supabase: QuadSupabaseClient,
  key: Buffer,
  tokens: TokenSet,
  clientId: string,
  expectedVersion: number | null,
): Promise<number> {
  return callRpc<number>(supabase, "swiggy_save_connection", {
    p_token_ciphertext: sealTokens(key, { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }),
    p_access_expires_at: tokens.accessExpiresAt,
    p_refresh_expires_at: tokens.refreshExpiresAt,
    p_scope: tokens.scope,
    p_client_id: clientId,
    p_expected_version: expectedVersion,
  });
}

const base = { guestDiscovery: false as const, attribution: "Powered by Swiggy" as const };

export async function getStatus(supabase: QuadSupabaseClient, env: Env = process.env, now = Date.now()): Promise<SwiggyStatus> {
  const problem = configProblem(env);
  if (problem) return { ...base, state: "unavailable", expiresAt: null, reason: problem };
  const row = await readConnectionRow(supabase);
  if (!row) return { ...base, state: "disconnected", expiresAt: null, reason: null };
  const connection = decrypt(getTokenKey(env)!, row);
  const expiresAt = Date.parse(row.accessExpiresAt);
  if (!connection || !(expiresAt > now)) return { ...base, state: "expired", expiresAt: null, reason: null };
  return { ...base, state: "connected", expiresAt: new Date(expiresAt).toISOString(), reason: null };
}

/** A usable access token for this request, with hooks for the MCP layer. */
export type ActiveConnection = {
  accessToken: string;
  /** Refreshes once (rotating the refresh token) and returns the new access token. */
  refresh(): Promise<string>;
  /** Forgets the connection (revoked or unrecoverable) and throws swiggy_expired. */
  expire(): Promise<never>;
};

function isFresh(connection: Connection, now: number): boolean {
  return Date.parse(connection.accessExpiresAt) - now > REFRESH_WINDOW_MS;
}

async function forget(supabase: QuadSupabaseClient): Promise<never> {
  try {
    await deleteConnection(supabase);
  } catch (error) {
    console.warn("[swiggy] could not clear expired connection", error instanceof MarketplaceError ? error.code : "error");
  }
  throw expired();
}

async function refreshConnection(
  supabase: QuadSupabaseClient,
  key: Buffer,
  connection: Connection,
  env: Env,
  now: () => number,
): Promise<Connection> {
  const refreshToken = connection.tokens.refreshToken;
  if (!refreshToken) return forget(supabase);
  let tokens: TokenSet;
  try {
    const metadata = await fetchServerMetadata(env);
    tokens = await refreshTokens(metadata, { refreshToken, clientId: connection.clientId }, now());
  } catch (error) {
    logOAuthFailure("refresh", error);
    if (error instanceof SwiggyOAuthError && error.kind === "invalid_grant") {
      // A concurrent request may already have rotated the token; use it if so.
      const latest = await readConnectionRow(supabase);
      const current = latest && latest.version !== connection.version ? decrypt(key, latest) : null;
      if (current && isFresh(current, now())) return current;
      return forget(supabase);
    }
    if (error instanceof SwiggyOAuthError && error.kind === "rate_limited") {
      throw new SwiggyRateLimitedError(error.retryAfterSeconds);
    }
    throw unavailable();
  }
  try {
    const version = await saveConnection(supabase, key, tokens, connection.clientId, connection.version);
    return {
      tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
      accessExpiresAt: tokens.accessExpiresAt,
      refreshExpiresAt: tokens.refreshExpiresAt,
      scope: tokens.scope,
      clientId: connection.clientId,
      version,
    };
  } catch (error) {
    if (error instanceof MarketplaceError && error.code === "stale_version") {
      // Another request saved a newer rotation first. Keep theirs in storage and
      // use the token we just received for this request only.
      console.warn("[swiggy] refresh lost a version race");
      const latest = await readConnectionRow(supabase);
      const current = latest ? decrypt(key, latest) : null;
      if (current && isFresh(current, now())) return current;
      return {
        ...connection,
        tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
        accessExpiresAt: tokens.accessExpiresAt,
      };
    }
    throw error;
  }
}

/**
 * Loads the caller's connection and returns a usable access token, refreshing
 * proactively when 60 s or less remain. Throws swiggy_unavailable (not
 * configured), swiggy_not_connected, swiggy_expired or rate_limited.
 */
export async function activeConnection(
  supabase: QuadSupabaseClient,
  env: Env = process.env,
  now: () => number = Date.now,
): Promise<ActiveConnection> {
  const key = requireKey(env);
  const row = await readConnectionRow(supabase);
  if (!row) throw notConnected();
  let connection = decrypt(key, row);
  if (!connection) return forget(supabase);
  // An access token that has already expired cannot be refreshed.
  if (!(Date.parse(connection.accessExpiresAt) > now())) throw expired();
  if (!isFresh(connection, now())) connection = await refreshConnection(supabase, key, connection, env, now);

  let refreshed = false;
  const active: ActiveConnection = {
    accessToken: connection.tokens.accessToken,
    async refresh() {
      if (refreshed) return forget(supabase);
      refreshed = true;
      connection = await refreshConnection(supabase, key, connection!, env, now);
      active.accessToken = connection.tokens.accessToken;
      return connection.tokens.accessToken;
    },
    expire: () => forget(supabase),
  };
  return active;
}

/** The decrypted connection for sign-out, or null when there is none or it cannot be read. */
export async function connectionForLogout(supabase: QuadSupabaseClient, env: Env = process.env): Promise<Connection | null> {
  const key = getTokenKey(env);
  if (!key) return null;
  const row = await readConnectionRow(supabase);
  return row ? decrypt(key, row) : null;
}
