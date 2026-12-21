import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getOrder } from "@/lib/checkout/repository";
import { parseOrderId } from "@/lib/checkout/schemas";

/** One of the viewer's orders, with their private pickup code. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await getOrder(supabase, parseOrderId((await params).id)));
  });
}
