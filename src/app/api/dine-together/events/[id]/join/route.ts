import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { changeDiningEvent } from "@/lib/social/repository";
import { parseDineChange, parseEventId } from "@/lib/social/schemas";

/** Joins a hosted meal. 409 event_full or event_closed. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const eventId = parseEventId((await params).id);
    const body = parseDineChange(await readJson(request));
    return json(await changeDiningEvent(supabase, "join", eventId, body));
  });
}
