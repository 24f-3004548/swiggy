import type { NextRequest } from "next/server";
import { getCircle } from "@/lib/circles/repository";
import { parseCircleHubId, parseCircleId } from "@/lib/circles/schemas";
import { handle, json, requireUser } from "@/lib/marketplace/api";

/** One circle with related public listings at the hub. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const circleId = parseCircleId((await params).id);
    const hubId = parseCircleHubId(request.nextUrl.searchParams.get("hubId"));
    return json(await getCircle(supabase, circleId, hubId));
  });
}
