import { assertSameOrigin, handle, json, requireUser } from "@/lib/marketplace/api";
import { unblockPerson } from "@/lib/social/repository";
import { parseSocialId } from "@/lib/social/schemas";

/** Unblocks a person. Idempotent. */
export async function DELETE(request: Request, { params }: { params: Promise<{ socialId: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const socialId = parseSocialId((await params).socialId);
    return json(await unblockPerson(supabase, socialId));
  });
}
