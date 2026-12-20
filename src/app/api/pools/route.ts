import type { NextRequest } from "next/server";
import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { createPool, listPools } from "@/lib/pools/repository";
import { parsePoolCreate } from "@/lib/pools/schemas";

/** Open pools at a hub, plus the viewer's recently ended pools. Account mode only. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const hubId = publicIdSchema.safeParse(request.nextUrl.searchParams.get("hubId"));
    if (!hubId.success) {
      throw new MarketplaceError("invalid_request", "Choose a hub to see its pools.");
    }
    const { supabase } = await requireUser();
    return json(await listPools(supabase, hubId.data));
  });
}

/** Creates a pool and joins the creator. Retrying with the same requestId is safe. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const create = parsePoolCreate(await readJson(request));
    return json(await createPool(supabase, create));
  });
}
