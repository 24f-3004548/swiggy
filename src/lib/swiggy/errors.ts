/** Swiggy-specific API errors. Messages are safe, user-facing copy; provider text is never echoed. */
import type { NextResponse } from "next/server";
import { handle, json } from "@/lib/marketplace/api";
import { MarketplaceError, errorBody } from "@/lib/marketplace/errors";

/** 429 with the provider's (or Quad's) Retry-After hint. */
export class SwiggyRateLimitedError extends MarketplaceError {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number | null, message = "Swiggy is busy. Wait a moment and try again.") {
    super("rate_limited", message);
    this.retryAfterSeconds = Math.min(Math.max(Math.ceil(retryAfterSeconds ?? 30), 1), 3600);
  }
}

export const notConnected = () =>
  new MarketplaceError("swiggy_not_connected", "Connect your Swiggy account to see live restaurants.");
export const expired = () =>
  new MarketplaceError("swiggy_expired", "Your Swiggy sign-in has expired. Connect Swiggy again.");
export const unavailable = (message = "Swiggy is unavailable right now. Try again later.") =>
  new MarketplaceError("swiggy_unavailable", message);
export const locationUnavailable = () =>
  new MarketplaceError("location_unavailable", "Live Swiggy listings aren't available for this campus yet.");

/** Like `handle`, plus `retryAfterSeconds` and a Retry-After header for rate limits. */
export function swiggyHandle(run: () => Promise<NextResponse>): Promise<NextResponse> {
  return handle(async () => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof SwiggyRateLimitedError) {
        const body = errorBody(error.code, error.message);
        const response = json(
          { error: { ...body.error, retryAfterSeconds: error.retryAfterSeconds } },
          error.status,
        );
        response.headers.set("Retry-After", String(error.retryAfterSeconds));
        return response;
      }
      throw error;
    }
  });
}
