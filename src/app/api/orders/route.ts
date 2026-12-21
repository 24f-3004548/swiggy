import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listOrders } from "@/lib/checkout/repository";

/** The viewer's orders, newest first. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await listOrders(supabase));
  });
}
