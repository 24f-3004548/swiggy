import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { setMenuAvailability } from "@/lib/vendor/repository";
import { parseMenuAvailability, parseMenuItemId } from "@/lib/vendor/schemas";

/** Marks a menu item available or unavailable. Open checkouts re-quote; confirmed amounts never rise. */
export async function PATCH(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const itemId = parseMenuItemId((await params).itemId);
    const body = parseMenuAvailability(await readJson(request));
    return json(await setMenuAvailability(supabase, itemId, body));
  });
}
