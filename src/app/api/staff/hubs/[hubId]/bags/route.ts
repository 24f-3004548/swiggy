import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listStaffBags } from "@/lib/pickup/repository";
import { parseHubId } from "@/lib/pickup/schemas";

/** The hub's bag queue, including bags redirected here as an alternate hub. */
export async function GET(_request: Request, { params }: { params: Promise<{ hubId: string }> }) {
  return handle(async () => {
    const { supabase } = await requireUser();
    const hubId = parseHubId((await params).hubId);
    return json(await listStaffBags(supabase, hubId));
  });
}
