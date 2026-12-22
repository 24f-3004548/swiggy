import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { ambassadorSetTask } from "@/lib/operations/repository";
import { parseTaskId, parseTaskUpdate } from "@/lib/operations/schemas";

type Context = { params: Promise<{ id: string }> };

/** Marks one onboarding task done or not done. */
export async function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    const id = parseTaskId((await params).id);
    const { supabase } = await requireUser();
    const update = parseTaskUpdate(await readJson(request));
    return json(await ambassadorSetTask(supabase, id, update));
  });
}
