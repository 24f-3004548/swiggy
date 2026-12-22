import type { NextRequest } from "next/server";
import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listSlots } from "@/lib/scheduling/repository";
import { parseSlotQuery } from "@/lib/scheduling/schemas";

/** Simulated pickup windows for one restaurant, hub and campus date. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const query = parseSlotQuery(request.nextUrl.searchParams);
    return json(await listSlots(supabase, query));
  });
}
