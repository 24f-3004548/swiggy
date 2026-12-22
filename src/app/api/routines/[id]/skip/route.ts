import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { skipRoutine } from "@/lib/routines/repository";
import { parseRoutineId, parseRoutineSkip } from "@/lib/routines/schemas";

/** Skips one occurrence, or restores it with `skip: false`. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const routineId = parseRoutineId((await params).id);
    const body = parseRoutineSkip(await readJson(request));
    return json(await skipRoutine(supabase, routineId, body));
  });
}
