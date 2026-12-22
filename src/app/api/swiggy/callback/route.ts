import { NextResponse, type NextRequest } from "next/server";
import { getAccount } from "@/lib/marketplace/api";
import { configProblem, saveConnection } from "@/lib/swiggy/connection";
import { OAUTH_COOKIE, consumeOAuthState, getTokenKey, oauthCookieOptions, openOAuthState } from "@/lib/swiggy/crypto";
import { exchangeCode, fetchServerMetadata, logOAuthFailure, publicOrigin, safeReturnTo } from "@/lib/swiggy/oauth";

const DEFAULT_RETURN_TO = "/discover";

type Outcome = "connected" | "denied" | "error";

function redirect(origin: string, returnTo: string, outcome: Outcome): NextResponse {
  const target = new URL(safeReturnTo(returnTo, origin) ?? DEFAULT_RETURN_TO, origin);
  target.searchParams.set("swiggy", outcome);
  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  // Single use: the state cookie is cleared whatever happened.
  response.cookies.set(OAUTH_COOKIE, "", oauthCookieOptions(0));
  return response;
}

/**
 * Swiggy redirects here after sign-in. Validates the sealed state against the
 * signed-in Quad user, exchanges the code, stores the encrypted tokens and
 * returns to the page the student started from. Provider error text is never
 * echoed.
 */
export async function GET(request: NextRequest) {
  let origin: string;
  try {
    origin = publicOrigin(request);
  } catch {
    origin = new URL(request.url).origin;
  }
  let returnTo = DEFAULT_RETURN_TO;
  try {
    const key = getTokenKey();
    const sealed = request.cookies.get(OAUTH_COOKIE)?.value;
    if (!key || configProblem() || !sealed) return redirect(origin, returnTo, "error");
    returnTo = openOAuthState(key, sealed)?.returnTo ?? DEFAULT_RETURN_TO;

    const params = request.nextUrl.searchParams;
    const account = await getAccount();
    if (!account.configured || !account.user) return redirect(origin, returnTo, "error");
    const checked = consumeOAuthState(key, sealed, { state: params.get("state"), userId: account.user.id });
    if (!checked.ok) {
      console.warn(`[swiggy-oauth] callback rejected state: ${checked.reason}`);
      return redirect(origin, returnTo, "error");
    }
    const providerError = params.get("error");
    if (providerError) return redirect(origin, returnTo, providerError === "access_denied" ? "denied" : "error");
    const code = params.get("code");
    if (!code || code.length > 2048) return redirect(origin, returnTo, "error");

    const metadata = await fetchServerMetadata();
    const tokens = await exchangeCode(metadata, {
      code,
      codeVerifier: checked.value.codeVerifier,
      redirectUri: checked.value.redirectUri,
      clientId: checked.value.clientId,
    });
    await saveConnection(account.supabase, key, tokens, checked.value.clientId, null);
    return redirect(origin, returnTo, "connected");
  } catch (error) {
    logOAuthFailure("callback", error);
    return redirect(origin, returnTo, "error");
  }
}
