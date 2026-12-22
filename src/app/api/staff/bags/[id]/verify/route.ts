import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { verifyBag } from "@/lib/pickup/repository";
import { parseBagId, parseBagVerify } from "@/lib/pickup/schemas";

/** Checks the code a student shows. Returns 200 for every outcome; never echoes the code. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const bagId = parseBagId((await params).id);
    const body = parseBagVerify(await readJson(request));
    return json(await verifyBag(supabase, bagId, body));
  });
}
