import { NextRequest } from "next/server";
import { vi } from "vitest";

/** Shared fake Supabase client and request builders for route contract tests. */

export const ORIGIN = "http://localhost:3000";

export function request(path: string, init: { method?: string; body?: unknown; origin?: string | null } = {}) {
  const method = init.method ?? "GET";
  const headers = new Headers({ "content-type": "application/json" });
  const origin = init.origin === undefined ? (method === "GET" ? null : ORIGIN) : init.origin;
  if (origin) headers.set("origin", origin);
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

export function signedIn(rpc: { data: unknown; error: unknown } = { data: {}, error: null }) {
  return {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "a0000000-0000-4000-8000-00000000000a", app_metadata: {} } },
        error: null,
      })),
    },
    rpc: vi.fn(async () => rpc),
  };
}

export function signedOut() {
  return {
    auth: { getUser: vi.fn(async () => ({ data: { user: null }, error: { message: "no session" } })) },
    rpc: vi.fn(),
  };
}

export const rpcError = (code: string, message = "Database says no.") => ({ data: null, error: { code, message } });

export const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });

export const read = async (response: Response) => ({
  status: response.status,
  body: response.status === 204 ? null : await response.json(),
});
