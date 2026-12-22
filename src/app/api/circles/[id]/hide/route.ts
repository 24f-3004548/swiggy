import type { NextRequest } from "next/server";
import { circleAction } from "@/lib/circles/repository";
import { parseCircleHide, parseCircleHubId, parseCircleId } from "@/lib/circles/schemas";
import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";

/** Hides a circle from the viewer's list, or shows it again with hidden: false. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const circleId = parseCircleId((await params).id);
    const hubId = parseCircleHubId(request.nextUrl.searchParams.get("hubId"));
    const body = parseCircleHide(await readJson(request));
    return json(await circleAction(supabase, circleId, hubId, body.hidden ? "hide" : "show", body.requestId));
  });
}
