import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getCheckout } from "@/lib/checkout/repository";
import { parseCheckoutPoolId } from "@/lib/checkout/schemas";

/** The viewer's checkout for a locked pool. Deadlines are applied first. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await getCheckout(supabase, parseCheckoutPoolId((await params).id)));
  });
}
