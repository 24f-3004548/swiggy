import { NextResponse } from "next/server";
import { assertSameOrigin, getAccount, handle, readJson } from "@/lib/marketplace/api";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { parseGuideEvent } from "@/lib/food-guide/schemas";

/**
 * Records an action on a Food Guide result for aggregate metrics. Stored only
 * for signed-in students, once per search, action and dish. Demo and
 * signed-out actions are accepted and not stored.
 */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const event = parseGuideEvent(await readJson(request));
    const account = await getAccount();
    if (account.configured && account.user) {
      const { error } = await account.supabase.rpc("record_guide_event", {
        p_query_id: event.queryId,
        p_action: event.action,
        p_item_id: event.itemId as string,
      });
      if (error) {
        if (error.code === "QA441") throw new MarketplaceError("unknown_query", "That search has expired.");
        if (error.code === "QA400") throw new MarketplaceError("invalid_request", "That Food Guide action is not valid.");
        console.error("[food-guide] event", error.code);
        throw new MarketplaceError("internal_error", "Something went wrong. Please try again.");
      }
    }
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  });
}
