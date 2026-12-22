import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { acknowledgeAdjustments } from "@/lib/checkout/repository";
import { parseAcknowledge, parseOrderId } from "@/lib/checkout/schemas";

/** Acknowledges items the restaurant removed after payment. Safe to repeat. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const orderId = parseOrderId((await params).id);
    // The body is optional; an empty one is treated as `{}`.
    const empty = (await request.clone().text()).trim() === "";
    parseAcknowledge(empty ? {} : await readJson(request));
    return json(await acknowledgeAdjustments(supabase, orderId));
  });
}
