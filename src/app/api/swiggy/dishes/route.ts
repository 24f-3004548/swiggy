import { type NextRequest } from "next/server";
import { json, requireUser } from "@/lib/marketplace/api";
import { activeConnection } from "@/lib/swiggy/connection";
import { searchDishes } from "@/lib/swiggy/discovery";
import { swiggyHandle } from "@/lib/swiggy/errors";
import { parseCampus, parseOffset, parseQuery, parseVeg } from "@/lib/swiggy/params";

/** Live Swiggy dishes near a campus reference point. Display-only. */
export async function GET(request: NextRequest) {
  return swiggyHandle(async () => {
    const { supabase, user } = await requireUser();
    const params = request.nextUrl.searchParams;
    const location = parseCampus(params);
    const query = parseQuery(params);
    const veg = parseVeg(params);
    const offset = parseOffset(params);
    const auth = await activeConnection(supabase);
    return json(await searchDishes({ userId: user.id, auth, location, query, veg, offset }));
  });
}
