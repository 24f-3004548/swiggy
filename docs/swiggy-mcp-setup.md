# Swiggy MCP setup

How Swiggy Quad connects to Swiggy's official MCP server for read-only
restaurant and menu discovery (issue #4): what is verified, what each student
must do, how to run it locally and what production access requires.

Quad never places Swiggy orders, edits Swiggy carts or takes payments.
Live listings are display-only and never enter Quad's simulated checkout.

## Verified facts (checked 2026-12-22)

From live, read-only requests to `https://mcp.swiggy.com`. No client was
registered and no tool was called:

| Check | Result |
| --- | --- |
| `GET /.well-known/oauth-protected-resource` | 200. Resource `https://mcp.swiggy.com`, authorization server `https://mcp.swiggy.com/auth`, scopes `mcp:tools mcp:resources mcp:prompts`, bearer in header. |
| `GET /.well-known/oauth-authorization-server` | 200. Authorize `/auth/authorize`, token `/auth/token`, registration `/auth/register`, `code_challenge_methods_supported: ["S256"]`, grants `authorization_code` and `refresh_token`, token auth methods `none`, `client_secret_post`, `client_secret_basic`. |
| Unauthenticated `initialize` on `POST /food` | 401 `invalid_token`, `WWW-Authenticate: Bearer realm="mcp", resource_metadata=…`. |

So there is **no anonymous guest access**. The documentation's "guest calls"
mean a signed-in Swiggy user who browses by coordinates instead of a saved
address. Quad therefore never calls `get_addresses`.

From the official documentation:

- OAuth 2.1 with PKCE (S256) for every caller; dynamic client registration
  (RFC 7591); sign-in on Swiggy's page with phone number and OTP.
- Redirect URIs: HTTPS, or `http://localhost` for development; exact match.
  New redirect URIs must be allowlisted by Swiggy (`builders@swiggy.in`).
- Tokens: access 5 days; refresh tokens rotate; authorization codes 120 s,
  single use; `invalid_grant` means re-authorize; 419 means the session was
  revoked.
- Food server `https://mcp.swiggy.com/food`; staging
  `https://mcp-staging.swiggy.com/food` (seeded data, needs allowlisting).
- Read-only tools Quad may use: `search_restaurants`, `search_menu`,
  `get_restaurant_menu`, with `latitude` and `longitude`. Prefer the
  tool-specific payload in `structuredContent`; when it is missing, the text
  content may contain a JSON `{success, data, message}` envelope. Do not parse
  human-readable text summaries as data.
- Rate limits are not published; 429 comes with `Retry-After`. Do not create a
  session per call.
- Production access is invite-based: apply when ready, staging is allowlisted
  during review, production after 48 hours of green staging.
- Brand rules: the Swiggy logo with "Powered by Swiggy" at every discovery
  surface; quote prices, delivery times and offers only as returned.
- The price unit is not documented. Quad shows prices "as reported" and never
  converts them to paise.

## How Quad uses it

1. The student signs in to Quad (Quad accounts and Swiggy authorization stay
   separate).
2. `POST /api/swiggy/connect` discovers the server metadata, registers a client
   once per redirect URI (or uses `SWIGGY_CLIENT_ID`), creates PKCE and state,
   stores them in a short-lived encrypted httpOnly cookie and returns the
   authorize URL.
3. The student signs in on Swiggy's page. `GET /api/swiggy/callback` checks the
   state, user and age, exchanges the code and stores the tokens encrypted
   (AES-256-GCM with `SWIGGY_TOKEN_KEY`) in `public.swiggy_connections`, which
   only that student's session can read.
4. Discovery routes call the read-only tools with the student's own token and
   the campus reference point (`docs/tiss-campus-data.md`), refresh tokens
   before expiry and report expiry, rate limits and outages honestly.
5. `DELETE /api/swiggy/connection` logs out at Swiggy (best effort) and deletes
   the stored tokens.

Food Guide uses the same per-student connection for its display-only live
listings; signed-out or unconnected students simply get none.

Tool access is guarded twice: an allowlist of the three read-only tools, and a
check of each tool's own description (destructive or write tools, and tools
needing inputs Quad does not send, are refused). `place_food_order`,
`update_food_cart` and `get_addresses` can never be called.

The live `get_restaurant_menu` schema observed on 2026-12-22 marks
`addressId` required, while Swiggy's published docs allow the campus
`latitude`/`longitude` pair instead. Quad sends only those campus coordinates
when the schema omits either coordinate field or declares it numeric; it
refuses a field the schema explicitly declares with an incompatible type. It
never retrieves or sends a saved address ID. Confirm the provider accepts
this documented alternative.

## Local setup

```bash
# .env.local (server only)
SWIGGY_TOKEN_KEY=$(openssl rand -base64 32)
QUAD_PUBLIC_ORIGIN=http://localhost:3000   # must match how you open the app
# SWIGGY_MCP_URL=https://mcp-staging.swiggy.com/food   # once staging is allowlisted
```

Then sign in to Quad, open Discover, choose "Connect Swiggy" and complete the
Swiggy sign-in. The first connect registers a client for
`http://localhost:3000/api/swiggy/callback` with Swiggy's dynamic registration.
That exact URI must also be allowlisted by Swiggy.

## Status of live verification

| Item | Status |
| --- | --- |
| Discovery metadata and 401 behaviour | Verified live (read-only probes). |
| Client registration, sign-in, token exchange, token storage | Manually verified in a local browser on 2026-12-22. Refresh and logout remain unverified. |
| Tool schemas and live result parsing | Restaurant search succeeded. The parser now accepts the documented `structuredContent` payload and JSON-envelope fallback. Menu calls use campus coordinates if the schema exposes them despite requiring `addressId`; provider acceptance remains unverified. |
| Production or staging allowlisting | Approval status remains unverified; new callback URIs require Swiggy allowlisting. |

## Outstanding manual steps

1. Decide whether to apply for Swiggy MCP access (developer form linked from
   https://mcp.swiggy.com/builders/access/). The application asks for redirect
   URIs, static IP ranges, a security contact, a data-handling declaration and
   acceptance of the terms.
2. Generate `SWIGGY_TOKEN_KEY` for each environment and keep it out of source
   control.
3. Retest live menu loading with campus coordinates at both TISS campuses;
   verify refresh and logout, then record the results in this file.
4. Ship the official logo asset with the "Powered by Swiggy" label at each
   discovery surface, following the brand guidelines.
