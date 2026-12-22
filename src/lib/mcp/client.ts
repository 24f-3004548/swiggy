/**
 * Live MCP connection over Streamable HTTP with the official client
 * (@modelcontextprotocol/client v2). Only the configured endpoint is used, and
 * only hosts on the allowlist below are accepted.
 *
 * Swiggy's MCP servers use per-user OAuth 2.1 with PKCE. Each request uses the
 * signed-in student's own access token (see src/lib/swiggy); there is no
 * shared developer token.
 */
import { Client, ProtocolError, SdkHttpError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { ProviderError, type ProviderFailure } from "@/lib/food-guide/provider";
import type { McpCallResult, McpSession, McpToolDefinition } from "./types";

const ALLOWED_HOSTS = new Set(["mcp.swiggy.com", "mcp-staging.swiggy.com", "localhost", "127.0.0.1"]);
const CONNECT_TIMEOUT_MS = 3500;
export const DEFAULT_SWIGGY_MCP_URL = "https://mcp.swiggy.com/food";

export type McpConfig = { url: URL; token: string };

/** A failed MCP request with the HTTP status and Retry-After hint when the server sent them. */
export class McpProviderError extends ProviderError {
  readonly retryAfterSeconds: number | null;

  constructor(kind: ProviderFailure, status: number | null = null, retryAfterSeconds: number | null = null) {
    super(kind, status);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function isLocal(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

/** Parses an MCP endpoint, accepting only allowlisted hosts over HTTPS (or local HTTP). */
export function parseMcpUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (!ALLOWED_HOSTS.has(url.hostname)) return null;
    if (url.protocol !== "https:" && !(isLocal(url) && url.protocol === "http:")) return null;
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * The Swiggy Food MCP endpoint: SWIGGY_MCP_URL when set, otherwise the
 * production server. Null when SWIGGY_MCP_URL is set to a host that is not allowed.
 */
export function getSwiggyMcpUrl(env: Record<string, string | undefined> = process.env): URL | null {
  const raw = env.SWIGGY_MCP_URL?.trim();
  return parseMcpUrl(raw ? raw : DEFAULT_SWIGGY_MCP_URL);
}

/** Seconds from a Retry-After header (delta seconds or HTTP date), bounded to an hour. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  let seconds: number;
  if (/^\d+$/.test(trimmed)) seconds = Number(trimmed);
  else {
    const at = Date.parse(trimmed);
    if (Number.isNaN(at)) return null;
    seconds = Math.ceil((at - now) / 1000);
  }
  return Math.min(Math.max(seconds, 1), 3600);
}

type HttpObservation = { status: number | null; retryAfterSeconds: number | null };

function kindForStatus(status: number): ProviderFailure | null {
  if (status === 401 || status === 419) return "unauthorized";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "server";
  if (status >= 400) return "unavailable";
  return null;
}

function mapError(error: unknown, observed: HttpObservation = { status: null, retryAfterSeconds: null }): ProviderError {
  if (error instanceof ProviderError) return error;
  if (observed.status !== null) {
    const kind = kindForStatus(observed.status);
    if (kind) return new McpProviderError(kind, observed.status, kind === "rate_limited" ? observed.retryAfterSeconds : null);
  }
  if (error instanceof SdkHttpError) {
    const kind = kindForStatus(error.status);
    if (kind) return new McpProviderError(kind, error.status);
  }
  if (error instanceof ProtocolError) {
    // JSON-RPC errors documented by Swiggy.
    if (error.code === -32001) return new McpProviderError("unauthorized", 401);
    if (error.code === -32003) return new McpProviderError("unavailable", 403);
    if (error.code === -32000 && /rate|too many/i.test(error.message)) return new McpProviderError("rate_limited", 429);
  }
  const text = error instanceof Error ? `${error.name} ${error.message}` : "";
  if (/\b419\b/.test(text)) return new McpProviderError("unauthorized", 419);
  if (/401|unauthori[sz]ed/i.test(text)) return new McpProviderError("unauthorized", 401);
  if (/timeout|timed out|abort/i.test(text)) return new ProviderError("timeout");
  if (/429|rate limit|too many/i.test(text)) return new McpProviderError("rate_limited", 429);
  return new ProviderError("unavailable");
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProviderError("timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Opens a session with a bearer token. The token is only ever placed in the
 * Authorization header by the SDK; it is never logged. Errors carry the last
 * HTTP status (401, 419, 429 with Retry-After) so callers can refresh, expire
 * or back off.
 */
export async function connectMcp(config: McpConfig, options: { timeoutMs?: number } = {}): Promise<McpSession> {
  const url = parseMcpUrl(config.url.href);
  if (!url) throw new ProviderError("unconfigured");
  const timeoutMs = options.timeoutMs ?? CONNECT_TIMEOUT_MS;
  const observed: HttpObservation = { status: null, retryAfterSeconds: null };
  const observingFetch: typeof fetch = async (input, init) => {
    const response = await fetch(input, { ...init, redirect: "error" });
    if (!response.ok) {
      observed.status = response.status;
      observed.retryAfterSeconds = parseRetryAfter(response.headers.get("retry-after"));
    }
    return response;
  };
  const client = new Client({ name: "swiggy-quad", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    authProvider: { token: async () => config.token },
    fetch: observingFetch,
  });
  const reset = () => {
    observed.status = null;
    observed.retryAfterSeconds = null;
  };
  try {
    await withTimeout(client.connect(transport), timeoutMs);
  } catch (error) {
    await client.close().catch(() => {});
    throw mapError(error, observed);
  }

  return {
    async listTools(): Promise<McpToolDefinition[]> {
      reset();
      try {
        const { tools } = await client.listTools(undefined, { timeout: timeoutMs });
        return tools as McpToolDefinition[];
      } catch (error) {
        throw mapError(error, observed);
      }
    },
    async callTool(name, args, callTimeoutMs): Promise<McpCallResult> {
      reset();
      try {
        return (await client.callTool({ name, arguments: args }, { timeout: callTimeoutMs })) as McpCallResult;
      } catch (error) {
        throw mapError(error, observed);
      }
    },
    async close() {
      await client.close().catch(() => {});
    },
  };
}

/** Opens a session to a Swiggy MCP endpoint with one student's access token. */
export function connectMcpWithToken(url: URL, token: string, options: { timeoutMs?: number } = {}): Promise<McpSession> {
  return connectMcp({ url, token }, options);
}
