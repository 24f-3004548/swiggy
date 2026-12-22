import { handle, json, requireUser } from "@/lib/marketplace/api";
import { ambassadorMetrics } from "@/lib/operations/repository";

/** Aggregate campus metrics for ambassadors. Small counts are suppressed. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await ambassadorMetrics(supabase));
  });
}
