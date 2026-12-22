/**
 * Minimal server-side Sarvam client: POST JSON with a time budget, bounded
 * retries on 429 and 5xx only, and typed failures. Plain fetch rather than the
 * SDK so no hidden retries spend the account's low request-per-minute budget.
 * Docs: https://docs.sarvam.ai/api-reference/chat/chat-completions-v1
 */
import { ProviderError, RateLimiter } from "@/lib/food-guide/provider";

export const SARVAM_BASE_URL = "https://api.sarvam.ai";

export type SarvamConfig = { apiKey: string };

export function getSarvamConfig(env: Record<string, string | undefined> = process.env): SarvamConfig | null {
  const apiKey = env.SARVAM_API_KEY?.trim();
  return apiKey ? { apiKey } : null;
}

export type SarvamClientOptions = {
  fetch?: typeof fetch;
  /** Total time for all attempts. */
  budgetMs?: number;
  attempts?: number;
  limiter?: RateLimiter;
};

// Shared by every request on this instance. Sarvam limits are per account.
// A Hinglish search makes two calls (intent and reply), so this allows about
// 30 searches a minute per instance before the rules engine answers alone.
const defaultLimiter = new RateLimiter(60, 60_000);

function classify(status: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError("unauthorized", status);
  if (status === 402) return new ProviderError("quota", status);
  if (status === 429) return new ProviderError("rate_limited", status);
  if (status >= 500) return new ProviderError("server", status);
  return new ProviderError("invalid_response", status);
}

export async function sarvamPost(
  config: SarvamConfig,
  path: "/v1/chat/completions" | "/translate",
  body: unknown,
  options: SarvamClientOptions = {},
): Promise<unknown> {
  const doFetch = options.fetch ?? fetch;
  const attempts = options.attempts ?? 2;
  const deadline = Date.now() + (options.budgetMs ?? 5000);
  if (!(options.limiter ?? defaultLimiter).take("sarvam")) throw new ProviderError("rate_limited");

  let last: ProviderError = new ProviderError("unavailable");
  for (let attempt = 0; attempt < attempts; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 200) break;
    try {
      const response = await doFetch(`${SARVAM_BASE_URL}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "api-subscription-key": config.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(remaining),
        cache: "no-store",
      });
      if (!response.ok) throw classify(response.status);
      try {
        return await response.json();
      } catch {
        throw new ProviderError("invalid_response", response.status);
      }
    } catch (error) {
      last =
        error instanceof ProviderError
          ? error
          : error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
            ? new ProviderError("timeout")
            : new ProviderError("unavailable");
      if (!last.retryable || attempt + 1 >= attempts) throw last;
      await new Promise((resolve) => setTimeout(resolve, Math.min(300 * (attempt + 1), Math.max(0, deadline - Date.now()))));
    }
  }
  throw last;
}
