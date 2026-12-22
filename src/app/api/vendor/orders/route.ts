import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getVendorOrders } from "@/lib/vendor/repository";
import { parseRestaurantQuery } from "@/lib/vendor/schemas";

/** Consolidated batches per hub and dispatch window. */
export async function GET(request: Request) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const restaurantId = parseRestaurantQuery(request);
    return json(await getVendorOrders(supabase, restaurantId));
  });
}
