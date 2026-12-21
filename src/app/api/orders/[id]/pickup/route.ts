import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { updatePickup } from "@/lib/checkout/repository";
import { parseOrderId, parsePickupUpdate } from "@/lib/checkout/schemas";

/** Sets pickup assistance or an alternate hub until the order is dispatched. Retrying with the same requestId is safe. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const orderId = parseOrderId((await params).id);
    const body = parsePickupUpdate(await readJson(request));
    return json(await updatePickup(supabase, orderId, body));
  });
}
