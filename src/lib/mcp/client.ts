/**
 * Live MCP connection over Streamable HTTP with the official client
 * (@modelcontextprotocol/client v2). Only the configured endpoint is used, and
 * only hosts on the allowlist below are accepted.
 *
 * Swiggy's MCP servers use per-user OAuth 2.1 with PKCE. SWIGGY_MCP_TOKEN is
 * an access token obtained through that flow for local development; this
 * round does not implement the browser sign-in flow.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { ProviderError } from "@/lib/food-guide/provider";
import type { McpCallResult, McpSession, McpToolDefinition } from "./types";

const ALLOWED_HOSTS = new Set(["mcp.swiggy.com", "localhost", "127.0.0.1"]);
const CONNECT_TIMEOUT_MS = 3500;

export type McpConfig = { url: URL; token: string };

/** Null unless both settings exist, the URL is HTTPS (or local HTTP) and the host is allowed. */
export function getMcpConfig(env: Record<string, string | undefined> = process.env): McpConfig | null {
  const raw = env.SWIGGY_MCP_URL?.trim();
  const token = env.SWIGGY_MCP_TOKEN?.trim();
  if (!raw || !token) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!ALLOWED_HOSTS.has(url.hostname) || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
      return null;
    }
    return { url, token };
  } catch {
    return null;
  }
}

function mapError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  const text = error instanceof Error ? `${error.name} ${error.message}` : "";
  if (/401|403|unauthori[sz]ed|forbidden/i.test(text)) return new ProviderError("unauthorized");
  if (/timeout|timed out|abort/i.test(text)) return new ProviderError("timeout");
  if (/429|rate/i.test(text)) return new ProviderError("rate_limited");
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

export async function connectMcp(config: McpConfig): Promise<McpSession> {
  const client = new Client({ name: "swiggy-quad", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(config.url, {
    authProvider: { token: async () => config.token },
  });
  try {
    await withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS);
  } catch (error) {
    await client.close().catch(() => {});
    throw mapError(error);
  }

  return {
    async listTools(): Promise<McpToolDefinition[]> {
      try {
        const { tools } = await client.listTools(undefined, { timeout: CONNECT_TIMEOUT_MS });
        return tools as McpToolDefinition[];
      } catch (error) {
        throw mapError(error);
      }
    },
    async callTool(name, args, timeoutMs): Promise<McpCallResult> {
      try {
        return (await client.callTool({ name, arguments: args }, { timeout: timeoutMs })) as McpCallResult;
      } catch (error) {
        throw mapError(error);
      }
    },
    async close() {
      await client.close().catch(() => {});
    },
  };
}
