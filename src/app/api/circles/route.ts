import type { NextRequest } from "next/server";
import { listCircles } from "@/lib/circles/repository";
import { parseCircleHubId } from "@/lib/circles/schemas";
import { handle, json, requireUser } from "@/lib/marketplace/api";

/** Food Circles on the hub's campus, hidden circles last. */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const hubId = parseCircleHubId(request.nextUrl.searchParams.get("hubId"));
    return json(await listCircles(supabase, hubId));
  });
}
