import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { changeMembership } from "@/lib/pools/repository";
import { parsePoolChange, parsePoolId } from "@/lib/pools/schemas";

/** Leaves a pool for the signed-in student. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const poolId = parsePoolId((await params).id);
    const change = parsePoolChange(await readJson(request));
    return json(await changeMembership(supabase, "leave", poolId, change));
  });
}
