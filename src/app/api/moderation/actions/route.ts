import { NextResponse } from "next/server";
import { assertSameOrigin, handle, readJson, requireUser } from "@/lib/marketplace/api";
import { takeModerationAction } from "@/lib/moderation/repository";
import { parseModerationAction } from "@/lib/moderation/schemas";

/** Hides a reported event or circle, or restricts a reported person. Retrying is safe. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const body = parseModerationAction(await readJson(request));
    await takeModerationAction(supabase, body);
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  });
}
