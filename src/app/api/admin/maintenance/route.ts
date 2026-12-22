import { handle, json, requireUser } from "@/lib/marketplace/api";
import { maintenanceStatus } from "@/lib/operations/repository";

/** Scheduler and settlement health. Administrators only, enforced by the database. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await maintenanceStatus(supabase));
  });
}
