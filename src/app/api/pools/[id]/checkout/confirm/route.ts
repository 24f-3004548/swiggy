import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { quoteAction } from "@/lib/checkout/repository";
import { parseCheckoutPoolId, parseQuoteAction } from "@/lib/checkout/schemas";

/** Confirms the quote version the viewer reviewed. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const poolId = parseCheckoutPoolId((await params).id);
    const body = parseQuoteAction(await readJson(request));
    return json(await quoteAction(supabase, "confirm", poolId, body));
  });
}
