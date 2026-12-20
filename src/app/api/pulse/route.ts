import type { NextRequest } from "next/server";
import { handle, json, requireUser } from "@/lib/marketplace/api";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { listPulse } from "@/lib/pools/repository";

/** Aggregate pool activity at a hub. No student identities, carts or exact locations. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const hubId = publicIdSchema.safeParse(request.nextUrl.searchParams.get("hubId"));
    if (!hubId.success) {
      throw new MarketplaceError("invalid_request", "Choose a hub to see campus activity.");
    }
    const { supabase } = await requireUser();
    return json(await listPulse(supabase, hubId.data));
  });
}
