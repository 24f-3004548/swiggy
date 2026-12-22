import type { NextRequest } from "next/server";
import { circleAction } from "@/lib/circles/repository";
import { parseCircleChange, parseCircleHubId, parseCircleId } from "@/lib/circles/schemas";
import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";

/** Leaves a circle. Idempotent. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const circleId = parseCircleId((await params).id);
    const hubId = parseCircleHubId(request.nextUrl.searchParams.get("hubId"));
    const body = parseCircleChange(await readJson(request));
    return json(await circleAction(supabase, circleId, hubId, "leave", body.requestId));
  });
}
