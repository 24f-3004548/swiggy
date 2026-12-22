-- Per-student Swiggy MCP authorization (issue #4).
--
-- Swiggy MCP requires OAuth 2.1 with PKCE for every caller (verified: an
-- unauthenticated initialize returns 401 with resource metadata). Each
-- student connects their own Swiggy account; no shared developer token is
-- used for discovery. Tokens are encrypted by the app server (AES-256-GCM with
-- SWIGGY_TOKEN_KEY) before they reach the database, so this table only ever
-- holds ciphertext. Only the owner can read or delete their row, through the
-- functions below. Quad sign-in and Swiggy authorization stay separate.
--
-- Dynamic client registrations (RFC 7591) are cached per redirect URI so the
-- app registers once per deployment URL, not once per student.

create table public.swiggy_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- base64(iv || ciphertext || tag) of {accessToken, refreshToken}. Never plaintext.
  token_ciphertext text not null check (length(token_ciphertext) between 40 and 8192),
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  scope text not null default 'mcp:tools' check (length(scope) <= 200),
  client_id text not null check (length(client_id) between 1 and 200),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0)
);

create table quad_private.swiggy_oauth_clients (
  redirect_uri text primary key check (redirect_uri ~ '^(https://|http://localhost[:/]|http://127\.0\.0\.1[:/])'),
  client_id text not null check (length(client_id) between 1 and 200),
  created_at timestamptz not null default now()
);

alter table public.swiggy_connections enable row level security;
revoke all on table public.swiggy_connections from anon, authenticated;
revoke all on table quad_private.swiggy_oauth_clients from anon, authenticated;

-- The caller's own connection (ciphertext for the server to decrypt), or null.
create function public.swiggy_get_connection()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  return (
    select jsonb_build_object(
      'tokenCiphertext', c.token_ciphertext,
      'accessExpiresAt', quad_private.iso(c.access_expires_at),
      'refreshExpiresAt', quad_private.iso(c.refresh_expires_at),
      'scope', c.scope,
      'clientId', c.client_id,
      'connectedAt', quad_private.iso(c.connected_at),
      'version', c.version
    )
    from public.swiggy_connections c where c.user_id = auth.uid()
  );
end;
$$;

-- Saves (or rotates) the caller's tokens. p_expected_version guards against
-- two concurrent refreshes overwriting a newer rotated refresh token: pass
-- null to create or replace after a fresh authorization.
create function public.swiggy_save_connection(
  p_token_ciphertext text, p_access_expires_at timestamptz, p_refresh_expires_at timestamptz,
  p_scope text, p_client_id text, p_expected_version integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_version integer;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if p_expected_version is null then
    insert into public.swiggy_connections (user_id, token_ciphertext, access_expires_at, refresh_expires_at, scope, client_id)
      values (v_user, p_token_ciphertext, p_access_expires_at, p_refresh_expires_at, coalesce(p_scope, 'mcp:tools'), p_client_id)
      on conflict (user_id) do update set
        token_ciphertext = excluded.token_ciphertext, access_expires_at = excluded.access_expires_at,
        refresh_expires_at = excluded.refresh_expires_at, scope = excluded.scope, client_id = excluded.client_id,
        connected_at = now(), updated_at = now(), version = public.swiggy_connections.version + 1
      returning version into v_version;
  else
    update public.swiggy_connections c set
      token_ciphertext = p_token_ciphertext, access_expires_at = p_access_expires_at,
      refresh_expires_at = p_refresh_expires_at, scope = coalesce(p_scope, c.scope),
      updated_at = now(), version = c.version + 1
    where c.user_id = v_user and c.version = p_expected_version
    returning version into v_version;
    if v_version is null then
      raise exception 'The Swiggy connection changed. Try again.' using errcode = 'QA409';
    end if;
  end if;
  return v_version;
end;
$$;

create function public.swiggy_delete_connection()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  delete from public.swiggy_connections c where c.user_id = auth.uid();
end;
$$;

-- Client registration cache. Client ids from dynamic registration are public
-- identifiers (token_endpoint_auth_method "none"), not secrets.
create function public.swiggy_client_for(p_redirect_uri text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.client_id from quad_private.swiggy_oauth_clients c where c.redirect_uri = p_redirect_uri
$$;

create function public.swiggy_save_client(p_redirect_uri text, p_client_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  insert into quad_private.swiggy_oauth_clients (redirect_uri, client_id) values (p_redirect_uri, p_client_id)
    on conflict (redirect_uri) do nothing;
  return (select c.client_id from quad_private.swiggy_oauth_clients c where c.redirect_uri = p_redirect_uri);
end;
$$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'swiggy_get_connection()',
    'swiggy_save_connection(text, timestamptz, timestamptz, text, text, integer)',
    'swiggy_delete_connection()',
    'swiggy_client_for(text)',
    'swiggy_save_client(text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', v_fn);
    execute format('grant execute on function public.%s to authenticated', v_fn);
  end loop;
end;
$$;
