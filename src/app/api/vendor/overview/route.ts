import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getVendorOverview } from "@/lib/vendor/repository";
import { parseRestaurantQuery } from "@/lib/vendor/schemas";

/** Today's summary for the selected restaurant. */
export async function GET(request: Request) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const restaurantId = parseRestaurantQuery(request);
    return json(await getVendorOverview(supabase, restaurantId));
  });
}
