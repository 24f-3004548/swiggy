import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { collectStaffBag } from "@/lib/pickup/repository";
import { parseBagCollect, parseBagId } from "@/lib/pickup/schemas";

/** Hands over a verified bag. 409 not_verified until the code is verified. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const bagId = parseBagId((await params).id);
    const body = parseBagCollect(await readJson(request));
    return json(await collectStaffBag(supabase, bagId, body));
  });
}
