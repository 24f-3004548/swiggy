import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getVendorMenu } from "@/lib/vendor/repository";
import { parseRestaurantQuery } from "@/lib/vendor/schemas";

/** The selected restaurant's menu with availability. */
export async function GET(request: Request) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const restaurantId = parseRestaurantQuery(request);
    return json(await getVendorMenu(supabase, restaurantId));
  });
}
