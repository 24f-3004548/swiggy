/** Shared provider plumbing: typed failures, a time budget and a rate limiter. */

export type ProviderFailure =
  | "unconfigured"
  | "unauthorized"
  | "quota"
  | "rate_limited"
  | "timeout"
  | "server"
  | "invalid_response"
  | "unavailable"
  | "forced";

/** A provider call failed. Carries no secrets, payloads or user text. */
export class ProviderError extends Error {
  readonly kind: ProviderFailure;
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(kind: ProviderFailure, status: number | null = null) {
    super(`provider ${kind}${status === null ? "" : ` (${status})`}`);
    this.name = "ProviderError";
    this.kind = kind;
    this.status = status;
    this.retryable = kind === "rate_limited" || kind === "server" || kind === "timeout";
  }
}

/** Logs a provider failure without credentials, request bodies or queries. */
export function logProviderFailure(provider: string, error: unknown): void {
  if (error instanceof ProviderError) {
    console.warn(`[${provider}] ${error.kind}${error.status === null ? "" : ` status=${error.status}`}`);
  } else {
    console.warn(`[${provider}] unexpected ${error instanceof Error ? error.name : "error"}`);
  }
}

/** Fixed-window limiter for outbound calls from this server instance. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit and returns false when the key is over its limit. */
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.hits.clear();
    return true;
  }
}

/** Test switch: behave as if every configured provider failed. */
export function providersForcedToFail(env: Record<string, string | undefined> = process.env): boolean {
  return env.FOOD_GUIDE_FORCE_PROVIDER_FAILURE === "1";
}
