export type SupabaseConfig = { url: string; publishableKey: string };

/**
 * Public Supabase settings, or null when accounts are not configured. Partial
 * or malformed settings also return null so the app falls back to demo mode
 * instead of failing open. Only the publishable key is read here; privileged
 * keys are never needed by the request path.
 */
export function getSupabaseConfig(
  env: Record<string, string | undefined> = process.env,
): SupabaseConfig | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) return null;
  try {
    const { protocol } = new URL(url);
    if (protocol !== "https:" && protocol !== "http:") return null;
  } catch {
    return null;
  }
  return { url, publishableKey };
}
