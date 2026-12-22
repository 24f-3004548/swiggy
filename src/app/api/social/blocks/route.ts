import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { blockPerson, listBlocks } from "@/lib/social/repository";
import { parseBlockCreate } from "@/lib/social/schemas";

/** People the viewer has blocked. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await listBlocks(supabase));
  });
}

/** Blocks a person by their opaque social ID. Idempotent. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const body = parseBlockCreate(await readJson(request));
    return json(await blockPerson(supabase, body));
  });
}
