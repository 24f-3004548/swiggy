import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { withdraw } from "@/lib/checkout/repository";
import { parseCheckoutPoolId, parseVersionAction } from "@/lib/checkout/schemas";

/** Withdraws from the checkout. Remaining participants must confirm a new quote. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const poolId = parseCheckoutPoolId((await params).id);
    const body = parseVersionAction(await readJson(request));
    return json(await withdraw(supabase, poolId, body));
  });
}
