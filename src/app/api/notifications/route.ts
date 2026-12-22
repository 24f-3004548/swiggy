import { handle, json, requireUser } from "@/lib/marketplace/api";
import { listNotifications } from "@/lib/routines/repository";

/** Simulated in-app reminders and reservation updates. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await listNotifications(supabase));
  });
}
