import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { markBatchItemUnavailable } from "@/lib/vendor/repository";
import { parseBatchId, parseBatchUnavailable } from "@/lib/vendor/schemas";

/** Removes an item from a batch with simulated refunds; affected students reconfirm. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const batchId = parseBatchId((await params).id);
    const body = parseBatchUnavailable(await readJson(request));
    return json(await markBatchItemUnavailable(supabase, batchId, body));
  });
}
