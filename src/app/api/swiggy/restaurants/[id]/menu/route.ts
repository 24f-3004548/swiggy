import { type NextRequest } from "next/server";
import { json, requireUser } from "@/lib/marketplace/api";
import { activeConnection } from "@/lib/swiggy/connection";
import { getRestaurantMenu } from "@/lib/swiggy/discovery";
import { swiggyHandle } from "@/lib/swiggy/errors";
import { parseCampus, parsePage, parseRestaurantId } from "@/lib/swiggy/params";

/** One page of a Swiggy restaurant's live menu. Display-only. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return swiggyHandle(async () => {
    const { supabase, user } = await requireUser();
    const restaurantId = parseRestaurantId((await params).id);
    const search = request.nextUrl.searchParams;
    const location = parseCampus(search);
    const page = parsePage(search);
    const auth = await activeConnection(supabase);
    return json(await getRestaurantMenu({ userId: user.id, auth, location, restaurantId, page }));
  });
}
