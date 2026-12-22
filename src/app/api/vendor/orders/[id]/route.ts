import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { setBatchStatus } from "@/lib/vendor/repository";
import { parseBatchId, parseBatchStatusUpdate } from "@/lib/vendor/schemas";

/** Moves a batch forward: new → accepted → preparing → ready_for_dispatch. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const batchId = parseBatchId((await params).id);
    const body = parseBatchStatusUpdate(await readJson(request));
    return json(await setBatchStatus(supabase, batchId, body));
  });
}
