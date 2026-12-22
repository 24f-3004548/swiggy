import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getDiningEvent } from "@/lib/social/repository";
import { parseEventId } from "@/lib/social/schemas";

/** One hosted meal. A hubId query parameter is accepted and ignored. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const eventId = parseEventId((await params).id);
    return json(await getDiningEvent(supabase, eventId));
  });
}
