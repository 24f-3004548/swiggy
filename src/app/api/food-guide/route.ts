import { getAccount, handle, json, readJson } from "@/lib/marketplace/api";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { runFoodGuide } from "@/lib/food-guide/orchestrator";
import { RateLimiter } from "@/lib/food-guide/provider";
import { parseGuideRequest } from "@/lib/food-guide/schemas";

/** Searches per minute per client. Defaults to 20; tests may raise it, within bounds. */
export function searchLimit(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.FOOD_GUIDE_RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(value) && value >= 1 && value <= 1000 ? value : 20;
}

// Per server instance. Signed-in students are keyed by account, others by address.
const limiter = new RateLimiter(searchLimit(), 60_000);

function clientKey(request: Request, userId: string | null): string {
  if (userId) return `user:${userId}`;
  return `ip:${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"}`;
}

/**
 * Food Guide search. Works without credentials using the demo catalog and the
 * browser's simulated pools; signed-in students get database data and real pools.
 * Read-only: it never changes carts, pools or orders.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const body = parseGuideRequest(await readJson(request));
    const account = await getAccount();
    const user = account.configured ? account.user : null;
    if (!limiter.take(clientKey(request, user?.id ?? null))) {
      throw new MarketplaceError("rate_limited", "Too many searches. Wait a moment and try again.");
    }
    const response = await runFoodGuide(body, {
      account: account.configured && user ? { supabase: account.supabase, userId: user.id } : null,
    });
    return json(response);
  });
}
