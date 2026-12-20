import type { NextRequest } from "next/server";
import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { parseCartUpdate, publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { fetchCart, replaceCart } from "@/lib/marketplace/repository";

/** The signed-in student's cart for one hub. Demo carts stay in the browser. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const hubId = publicIdSchema.safeParse(request.nextUrl.searchParams.get("hubId"));
    if (!hubId.success) {
      throw new MarketplaceError("invalid_request", "Choose a hub to see its cart.");
    }
    const { supabase, user } = await requireUser();
    return json(await fetchCart(supabase, user.id, hubId.data));
  });
}

/**
 * Replaces the complete cart for one hub. The body carries item IDs and
 * quantities only; charges are recomputed from trusted menu prices. A stale
 * version returns 409 and the client must refresh.
 */
export async function PUT(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase, user } = await requireUser();
    const update = parseCartUpdate(await readJson(request));
    return json(await replaceCart(supabase, user.id, update));
  });
}
