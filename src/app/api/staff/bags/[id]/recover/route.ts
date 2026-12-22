import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { recoverBag } from "@/lib/pickup/repository";
import { parseBagId, parseBagRecover } from "@/lib/pickup/schemas";

/** Unlocks a bag after an in-person identity check and issues the student a new code. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const bagId = parseBagId((await params).id);
    const body = parseBagRecover(await readJson(request));
    return json(await recoverBag(supabase, bagId, body));
  });
}
