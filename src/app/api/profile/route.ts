import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { errorBody } from "@/lib/marketplace/errors";
import { getProfile, updateProfile } from "@/lib/profile/repository";
import { parseProfilePatch } from "@/lib/profile/schemas";

/** The signed-in student's profile. Demo profiles stay in the browser. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await getProfile(supabase));
  });
}

/** Partial update. 409 returns the current profile so the client can merge and retry. */
export async function PATCH(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const result = await updateProfile(supabase, parseProfilePatch(await readJson(request)));
    if (!result.ok) return json({ ...errorBody(result.error.code, result.error.message), current: result.current }, 409);
    return json(result.profile);
  });
}
