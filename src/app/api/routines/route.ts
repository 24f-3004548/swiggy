import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { createRoutine, listRoutines } from "@/lib/routines/repository";
import { parseRoutineCreate } from "@/lib/routines/schemas";

export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await listRoutines(supabase));
  });
}

/** Creates a routine. Retrying with the same requestId returns the same routine. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const body = parseRoutineCreate(await readJson(request));
    return json(await createRoutine(supabase, body), 201);
  });
}
