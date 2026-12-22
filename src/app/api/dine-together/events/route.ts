import type { NextRequest } from "next/server";
import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listDiningEvents } from "@/lib/social/repository";
import { parseHubId } from "@/lib/social/schemas";

/** Upcoming hosted meals at a hub. 403 social_disabled when discovery is off. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const hubId = parseHubId(request.nextUrl.searchParams.get("hubId"), "Choose a hub to see its meals.");
    return json(await listDiningEvents(supabase, hubId));
  });
}
