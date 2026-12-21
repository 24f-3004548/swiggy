import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { claimShared } from "@/lib/checkout/repository";
import { parseCheckoutPoolId, parseSharedClaim } from "@/lib/checkout/schemas";

/** Shares one of the viewer's dishes, or claims portions of a shared dish. Retrying with the same requestId is safe. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const poolId = parseCheckoutPoolId((await params).id);
    const body = parseSharedClaim(await readJson(request));
    return json(await claimShared(supabase, poolId, body));
  });
}
