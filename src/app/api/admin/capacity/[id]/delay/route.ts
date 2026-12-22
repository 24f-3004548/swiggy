import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { delayWindow } from "@/lib/scheduling/repository";
import { parseCapacityDelay, parseWindowId } from "@/lib/scheduling/schemas";

/** Delays a pickup window. The database checks the admin or vendor permission. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const windowId = parseWindowId((await params).id);
    const body = parseCapacityDelay(await readJson(request));
    return json(await delayWindow(supabase, windowId, body));
  });
}
