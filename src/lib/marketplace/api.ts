import type { User } from "@supabase/supabase-js";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { createSupabaseServerClient, type QuadSupabaseClient } from "@/lib/supabase/server";
import { MarketplaceError, errorBody, statusFor } from "./errors";
import type { ApiErrorCode } from "./types";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 16 * 1024;

export function json<T>(body: T, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function errorResponse(code: ApiErrorCode, message: string): NextResponse {
  return json(errorBody(code, message), statusFor(code));
}

/** Runs a handler and converts expected and unexpected failures to safe JSON errors. */
export async function handle(run: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await run();
  } catch (error) {
    // Preserve Next.js control flow when a route needs request-time data.
    unstable_rethrow(error);
    if (error instanceof MarketplaceError) return errorResponse(error.code, error.message);
    console.error("[marketplace] unhandled", error instanceof Error ? error.name : "UnknownError");
    return errorResponse("internal_error", "Something went wrong. Please try again.");
  }
}

/**
 * Rejects cross-site mutations. Browsers send Origin on POST, PUT and DELETE;
 * a mismatch means another site is submitting with this user's cookies.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const target = new URL(request.url);
  // Next can normalize the loopback URL to localhost. Preserve the browser's
  // actual local host without accepting a different port or arbitrary host.
  const host = request.headers.get("host");
  if (target.hostname === "localhost" && host === target.host.replace("localhost", "127.0.0.1")) {
    target.hostname = "127.0.0.1";
  }
  if (origin !== null && origin !== target.origin) {
    throw new MarketplaceError("forbidden", "Requests must come from this site.");
  }
}

/** Reads a small JSON body. Malformed or oversized bodies are invalid requests. */
export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) {
    throw new MarketplaceError("invalid_request", "Request body is too large.");
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    throw new MarketplaceError("invalid_request", "Request body is too large.");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new MarketplaceError("invalid_request", "Request body must be JSON.");
  }
}

export type AccountContext =
  | { configured: false }
  | { configured: true; supabase: QuadSupabaseClient; user: User | null };

/** Resolves the verified account for this request. Identity never comes from the body. */
export async function getAccount(): Promise<AccountContext> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { configured: false };
  // getUser verifies the access token with Supabase Auth.
  const { data, error } = await supabase.auth.getUser();
  return { configured: true, supabase, user: error ? null : data.user };
}

/** The signed-in account, or a 401/503 error for private routes. */
export async function requireUser(): Promise<{ supabase: QuadSupabaseClient; user: User }> {
  const account = await getAccount();
  if (!account.configured) {
    throw new MarketplaceError(
      "accounts_unavailable",
      "Accounts are not available. Continue in demo mode.",
    );
  }
  if (!account.user) {
    throw new MarketplaceError("unauthenticated", "Sign in to continue.");
  }
  return { supabase: account.supabase, user: account.user };
}
