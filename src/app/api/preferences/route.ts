import { assertSameOrigin, handle, json, readJson, requireUser } from "@/lib/marketplace/api";
import { parsePreferences } from "@/lib/marketplace/preferences";
import { savePreferences } from "@/lib/marketplace/repository";

/** Saves the signed-in student's preferences. Demo preferences stay in the browser. */
export async function PUT(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const { supabase, user } = await requireUser();
    const preferences = parsePreferences(await readJson(request));
    return json(await savePreferences(supabase, user.id, preferences));
  });
}
