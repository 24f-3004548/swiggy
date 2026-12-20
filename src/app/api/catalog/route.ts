import type { NextRequest } from "next/server";
import { getAccount, handle, json } from "@/lib/marketplace/api";
import { publicIdSchema } from "@/lib/marketplace/cart";
import { getDemoCatalog } from "@/lib/marketplace/demo-catalog";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { fetchCatalog } from "@/lib/marketplace/repository";

/**
 * Catalog for one hub. Signed-in students read the seeded database; everyone
 * else gets the identical simulated demo catalog, so no credentials are needed.
 */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const hubId = publicIdSchema.safeParse(request.nextUrl.searchParams.get("hubId"));
    if (!hubId.success) {
      throw new MarketplaceError("invalid_request", "Choose a hub to see its menu.");
    }

    const account = await getAccount();
    const catalog =
      account.configured && account.user
        ? await fetchCatalog(account.supabase, hubId.data)
        : getDemoCatalog(hubId.data);
    if (!catalog) throw new MarketplaceError("unknown_hub", "That hub does not exist.");
    return json(catalog);
  });
}
