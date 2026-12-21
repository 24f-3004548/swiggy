import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import { assertSameOrigin, getAccount, handle, json, readJson } from "@/lib/marketplace/api";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { fetchPreferences } from "@/lib/marketplace/repository";
import type { Session } from "@/lib/marketplace/types";

const DEMO_SESSION: Session = { mode: "demo", signedIn: false, preferences: null, userId: null, role: null };
const SIGNED_OUT: Session = { mode: "account", signedIn: false, preferences: null, userId: null, role: null };

// Authorization data lives in app_metadata, which students cannot edit.
const roleOf = (user: User): "student" | "admin" =>
  user.app_metadata?.role === "admin" ? "admin" : "student";

const credentialsSchema = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

/**
 * Current session. `mode` is "account" when accounts are configured on this
 * server and "demo" otherwise; demo preferences stay in the browser.
 */
export async function GET() {
  return handle(async () => {
    const account = await getAccount();
    if (!account.configured) return json(DEMO_SESSION);
    if (!account.user) return json(SIGNED_OUT);
    const session: Session = {
      mode: "account",
      signedIn: true,
      preferences: await fetchPreferences(account.supabase, account.user.id),
      userId: account.user.id,
      role: roleOf(account.user),
    };
    return json(session);
  });
}

/** Signs in an existing account with email and password. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const account = await getAccount();
    if (!account.configured) {
      throw new MarketplaceError(
        "accounts_unavailable",
        "Accounts are not available. Continue in demo mode.",
      );
    }
    const parsed = credentialsSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new MarketplaceError("invalid_request", "Enter an email address and password.");
    }

    const { data, error } = await account.supabase.auth.signInWithPassword(parsed.data);
    if (error || !data.user) {
      if (error?.status === 429) {
        throw new MarketplaceError("rate_limited", "Too many attempts. Wait a minute and try again.");
      }
      throw new MarketplaceError("invalid_credentials", "That email and password do not match.");
    }

    const session: Session = {
      mode: "account",
      signedIn: true,
      preferences: await fetchPreferences(account.supabase, data.user.id),
      userId: data.user.id,
      role: roleOf(data.user),
    };
    return json(session);
  });
}

/** Signs out this browser and clears the session cookies. */
export async function DELETE(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const account = await getAccount();
    if (!account.configured) return json(DEMO_SESSION);
    if (account.user) await account.supabase.auth.signOut({ scope: "local" });
    return json(SIGNED_OUT);
  });
}
