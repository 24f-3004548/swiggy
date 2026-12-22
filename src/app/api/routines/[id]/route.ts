import { NextResponse } from "next/server";
import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { cancelRoutine, updateRoutine } from "@/lib/routines/repository";
import { parseRoutineId, parseRoutineUpdate } from "@/lib/routines/schemas";

type Context = { params: Promise<{ id: string }> };

/** Edits, pauses or resumes a routine. */
export async function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const routineId = parseRoutineId((await params).id);
    const body = parseRoutineUpdate(await readJson(request));
    return json(await updateRoutine(supabase, routineId, body));
  });
}

/** Cancels the routine and its pending reminders. */
export async function DELETE(request: Request, { params }: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const routineId = parseRoutineId((await params).id);
    await cancelRoutine(supabase, routineId);
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  });
}
