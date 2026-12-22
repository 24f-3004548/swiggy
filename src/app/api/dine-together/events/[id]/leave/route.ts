import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { changeDiningEvent } from "@/lib/social/repository";
import { parseDineChange, parseEventId } from "@/lib/social/schemas";

/** Leaves a hosted meal. Idempotent. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const eventId = parseEventId((await params).id);
    const body = parseDineChange(await readJson(request));
    return json(await changeDiningEvent(supabase, "leave", eventId, body));
  });
}
