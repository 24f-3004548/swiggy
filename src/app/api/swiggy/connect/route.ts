import { z } from "zod";
import { assertSameOrigin, json, readJson, requireUser } from "@/lib/marketplace/api";
import { MarketplaceError } from "@/lib/marketplace/errors";
import { configProblem } from "@/lib/swiggy/connection";
import { OAUTH_COOKIE, getTokenKey, oauthCookieOptions, sealOAuthState } from "@/lib/swiggy/crypto";
import { swiggyHandle, unavailable } from "@/lib/swiggy/errors";
import {
  buildAuthorizeUrl,
  createPkce,
  createState,
  ensureClient,
  fetchServerMetadata,
  logOAuthFailure,
  publicOrigin,
  redirectUriFor,
  safeReturnTo,
  toApiError,
} from "@/lib/swiggy/oauth";

const bodySchema = z.object({ returnTo: z.string().max(512).optional() }).strict();
const DEFAULT_RETURN_TO = "/discover";

/**
 * Starts Swiggy authorization for the signed-in student. Returns the Swiggy
 * authorize URL to open in the same tab, and sets a sealed, short-lived state
 * cookie that the callback checks.
 */
export async function POST(request: Request) {
  return swiggyHandle(async () => {
    assertSameOrigin(request);
    const { supabase, user } = await requireUser();
    const body = bodySchema.safeParse(await readJson(request));
    if (!body.success) throw new MarketplaceError("invalid_request", "That request is not valid.");
    const origin = publicOrigin(request);
    let returnTo = DEFAULT_RETURN_TO;
    if (body.data.returnTo !== undefined) {
      const safe = safeReturnTo(body.data.returnTo, origin);
      if (!safe) throw new MarketplaceError("invalid_request", "Return to a page on this site.");
      returnTo = safe;
    }
    const key = getTokenKey();
    if (configProblem() || !key) throw unavailable("Live Swiggy listings aren't set up on this site yet.");

    const redirectUri = redirectUriFor(origin);
    let authorizeUrl: string;
    let clientId: string;
    const pkce = createPkce();
    const state = createState();
    try {
      const metadata = await fetchServerMetadata();
      clientId = await ensureClient(supabase, metadata, redirectUri);
      authorizeUrl = buildAuthorizeUrl(metadata, { clientId, redirectUri, challenge: pkce.challenge, state });
    } catch (error) {
      logOAuthFailure("connect", error);
      throw toApiError(error);
    }

    const response = json({ authorizeUrl });
    response.cookies.set(
      OAUTH_COOKIE,
      sealOAuthState(key, {
        state,
        codeVerifier: pkce.verifier,
        returnTo,
        clientId,
        redirectUri,
        userId: user.id,
        createdAt: Date.now(),
      }),
      oauthCookieOptions(),
    );
    return response;
  });
}
