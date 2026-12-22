import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { adminUpdate } from "@/lib/operations/repository";
import { parseAdminEntity, parseAdminPatch, parseEntityId } from "@/lib/operations/schemas";

type Context = { params: Promise<{ entity: string; id: string }> };

/** Applies a versioned change to editable fields only. Every change is audited. */
export async function PATCH(request: Request, { params }: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    const raw = await params;
    const entity = parseAdminEntity(raw.entity);
    const id = parseEntityId(entity, raw.id);
    const { supabase } = await requireUser();
    const change = parseAdminPatch(entity, await readJson(request));
    return json(await adminUpdate(supabase, entity, id, change));
  });
}
