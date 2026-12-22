import { assertSameOrigin, json, requireUser } from "@/lib/marketplace/api";
import { connectionForLogout, deleteConnection, getStatus } from "@/lib/swiggy/connection";
import { swiggyHandle } from "@/lib/swiggy/errors";
import { fetchServerMetadata, logOAuthFailure, logout } from "@/lib/swiggy/oauth";

/**
 * Disconnects Swiggy: a best-effort sign-out at Swiggy, then the stored
 * tokens are deleted whatever Swiggy answered.
 */
export async function DELETE(request: Request) {
  return swiggyHandle(async () => {
    assertSameOrigin(request);
    const { supabase } = await requireUser();
    try {
      const connection = await connectionForLogout(supabase);
      if (connection) {
        const metadata = await fetchServerMetadata();
        await logout(metadata, {
          accessToken: connection.tokens.accessToken,
          refreshToken: connection.tokens.refreshToken,
          clientId: connection.clientId,
        });
      }
    } catch (error) {
      logOAuthFailure("logout", error);
    }
    await deleteConnection(supabase);
    return json(await getStatus(supabase));
  });
}
