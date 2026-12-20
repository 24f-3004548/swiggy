import { handle, json, requireUser } from "@/lib/marketplace/api";
import { getPool } from "@/lib/pools/repository";
import { parsePoolId } from "@/lib/pools/schemas";

/** One pool summary with the viewer's own membership. Deadlines are applied first. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const poolId = parsePoolId((await params).id);
    return json(await getPool(supabase, poolId));
  });
}
