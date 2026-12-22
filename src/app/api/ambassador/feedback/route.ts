import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { ambassadorFeedback } from "@/lib/operations/repository";
import { parseFeedbackCreate } from "@/lib/operations/schemas";

/** Records hub feedback on the ambassador's campus. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const input = parseFeedbackCreate(await readJson(request));
    return json(await ambassadorFeedback(supabase, input), 201);
  });
}
