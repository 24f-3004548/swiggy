import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { getSocialSettings, updateSocialSettings } from "@/lib/social/repository";
import { parseSettingsPatch } from "@/lib/social/schemas";

/** The viewer's social settings. Works even when discovery is off so anyone can opt out. */
export async function GET() {
  return handle(async () => {
    const { supabase } = await requireUser();
    return json(await getSocialSettings(supabase));
  });
}

/** Changes one or more settings. 409 stale_version when another tab changed them first. */
export async function PATCH(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    const patch = parseSettingsPatch(await readJson(request));
    return json(await updateSocialSettings(supabase, patch));
  });
}
