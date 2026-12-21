import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { quoteAction } from "@/lib/checkout/repository";
import { parseCheckoutPoolId, parseQuoteAction } from "@/lib/checkout/schemas";

/** Simulated payment of the server-computed share. No real money moves. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const poolId = parseCheckoutPoolId((await params).id);
    const body = parseQuoteAction(await readJson(request));
    return json(await quoteAction(supabase, "pay", poolId, body));
  });
}
