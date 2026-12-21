import type { NextRequest } from "next/server";
import { handle, json } from "@/lib/marketplace/api";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { findDemoHub } from "@/lib/marketplace/demo-catalog";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { suggestionsFor } from "@/lib/food-guide/suggestions";

/** Starter prompts for a hub, adapted to the time of day. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const hubId = publicIdSchema.safeParse(request.nextUrl.searchParams.get("hubId"));
    if (!hubId.success) throw new MarketplaceError("invalid_request", "Choose a hub first.");
    if (!findDemoHub(hubId.data)) throw new MarketplaceError("unknown_hub", "That hub does not exist.");
    return json({ suggestions: suggestionsFor(new Date()) });
  });
}
