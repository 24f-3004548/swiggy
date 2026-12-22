import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getVendorDemand } from "@/lib/vendor/repository";
import { parseRestaurantQuery } from "@/lib/vendor/schemas";

/** Aggregate, suppressed demand for upcoming windows. */
export async function GET(request: Request) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const restaurantId = parseRestaurantQuery(request);
    return json(await getVendorDemand(supabase, restaurantId));
  });
}
