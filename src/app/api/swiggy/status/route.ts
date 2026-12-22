import { json, requireUser } from "@/lib/marketplace/api";
import { getStatus } from "@/lib/swiggy/connection";
import { swiggyHandle } from "@/lib/swiggy/errors";

/** The signed-in student's Swiggy connection state. Never includes tokens. */
export async function GET() {
  return swiggyHandle(async () => {
    const { supabase } = await requireUser();
    return json(await getStatus(supabase));
  });
}
