import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listStaffHubs } from "@/lib/pickup/repository";

/** Hubs the signed-in staff member is assigned to. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await listStaffHubs(supabase));
  });
}
