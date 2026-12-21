import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { voteSplit } from "@/lib/checkout/repository";
import { parseCheckoutPoolId, parseVote } from "@/lib/checkout/schemas";

/** Votes for an equal split. EQUAL applies only when every participant agrees. Retrying with the same requestId is safe. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const poolId = parseCheckoutPoolId((await params).id);
    const body = parseVote(await readJson(request));
    return json(await voteSplit(supabase, poolId, body));
  });
}
