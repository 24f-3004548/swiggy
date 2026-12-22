import { MarketplaceError } from "@/lib/marketplace/errors";
import { callRpc } from "@/lib/operations/rpc";
import type { QuadSupabaseClient } from "@/lib/supabase/server";
import type { PreferredLanguage, ProfilePatch, StudentProfile, ThemePreference } from "./types";

export function getProfile(supabase: QuadSupabaseClient): Promise<StudentProfile> {
  return callRpc<StudentProfile>(supabase, "get_profile", {});
}

export type ProfileUpdateResult =
  | { ok: true; profile: StudentProfile }
  | { ok: false; error: MarketplaceError; current: StudentProfile };

/** Partial update. A version conflict returns the current profile so the client can merge. */
export async function updateProfile(supabase: QuadSupabaseClient, patch: ProfilePatch): Promise<ProfileUpdateResult> {
  const { version, requestId, ...fields } = patch;
  try {
    const profile = await callRpc<StudentProfile>(supabase, "update_profile", {
      p_patch: fields,
      p_version: version,
      p_request_id: requestId,
    });
    return { ok: true, profile };
  } catch (error) {
    if (error instanceof MarketplaceError && error.code === "stale_version") {
      return { ok: false, error, current: await getProfile(supabase) };
    }
    throw error;
  }
}

/** Appearance sync from PUT /api/preferences. Undefined leaves a value unchanged. */
export async function setAppearance(
  supabase: QuadSupabaseClient,
  language: PreferredLanguage | null | undefined,
  theme: ThemePreference | null | undefined,
): Promise<void> {
  if (language == null && theme == null) return;
  await callRpc(supabase, "set_appearance", { p_language: language ?? null, p_theme: theme ?? null });
}

/** Profile fields shown with the session. Null when the student has not set them. */
export async function fetchProfileSummary(
  supabase: QuadSupabaseClient,
  userId: string,
): Promise<{ displayName: string | null; language: PreferredLanguage | null; theme: ThemePreference | null }> {
  const { data, error } = await supabase
    .from("student_profiles" as never)
    .select("display_name, language, theme")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return { displayName: null, language: null, theme: null };
  const row = data as { display_name: string | null; language: PreferredLanguage; theme: ThemePreference };
  return { displayName: row.display_name, language: row.language, theme: row.theme };
}
