import { createHmac } from "node:crypto";
import type { RateLimiter } from "@/lib/food-guide/provider";
import type { QuadSupabaseClient } from "@/lib/supabase/server";

/**
 * Request limits shared by every app instance (issue #16).
 *
 * Signed-in callers are counted in the database by account (the function
 * ignores any key we pass and uses auth.uid()). Signed-out callers are counted
 * by an HMAC of their address with RATE_LIMIT_SECRET, so the raw address is
 * never stored and one client cannot spend another's allowance. Without
 * Supabase or the secret, or if the database call fails, the per-instance
 * limiter applies instead.
 */

export type LimitInput = {
  scope: string;
  limit: number;
  windowSeconds: number;
  supabase: QuadSupabaseClient | null;
  userId: string | null;
  address: string;
  fallback: RateLimiter;
  env?: Record<string, string | undefined>;
};

/** The caller's address from the first X-Forwarded-For hop (set by the hosting proxy). */
export function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export function anonymousKey(secret: string, scope: string, address: string): string {
  return createHmac("sha256", secret).update(`${scope}:${address}`).digest("hex");
}

function secretFrom(env: Record<string, string | undefined>): string | null {
  const secret = env.RATE_LIMIT_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : null;
}

/** True when the request may proceed. */
export async function takeLimit(input: LimitInput): Promise<boolean> {
  const env = input.env ?? process.env;
  const localKey = input.userId ? `user:${input.userId}` : `ip:${input.address}`;
  const secret = secretFrom(env);
  if (input.supabase && (input.userId || secret)) {
    const rpc = input.supabase.rpc as unknown as (
      name: string,
      params: Record<string, unknown>,
    ) => PromiseLike<{ data: { allowed?: boolean } | null; error: { code: string } | null }>;
    const { data, error } = await rpc.call(input.supabase, "take_rate_limit", {
      p_scope: input.scope,
      p_key: input.userId ? null : anonymousKey(secret!, input.scope, input.address),
      p_limit: input.limit,
      p_window_seconds: input.windowSeconds,
    });
    if (!error && typeof data?.allowed === "boolean") return data.allowed;
    // Fall back rather than fail closed; log the code only.
    console.warn("[rate-limit] shared limiter unavailable", error?.code ?? "invalid_response");
  }
  return input.fallback.take(localKey);
}
