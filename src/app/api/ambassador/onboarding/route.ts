import { handle, json, requireUser } from "@/lib/marketplace/api";
import { ambassadorOnboarding } from "@/lib/operations/repository";

/** The ambassador's campus, its hubs and the onboarding checklist. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await ambassadorOnboarding(supabase));
  });
}
