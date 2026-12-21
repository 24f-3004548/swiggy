import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { collectBag } from "@/lib/checkout/repository";
import { parseOrderId, parsePickupCollect } from "@/lib/checkout/schemas";

/** Simulated hub handoff with the private pickup code. Retrying with the same requestId is safe. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const orderId = parseOrderId((await params).id);
    const body = parsePickupCollect(await readJson(request));
    return json(await collectBag(supabase, orderId, body));
  });
}
