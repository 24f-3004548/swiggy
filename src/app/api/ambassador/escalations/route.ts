import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { ambassadorEscalate } from "@/lib/operations/repository";
import { parseEscalationCreate } from "@/lib/operations/schemas";

/** Opens an incident for a hub on the ambassador's campus. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const input = parseEscalationCreate(await readJson(request));
    return json(await ambassadorEscalate(supabase, input), 201);
  });
}
