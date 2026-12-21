-- LOCAL DEVELOPMENT ONLY. Simulated accounts for isolation and admin testing.
-- This file runs only through `supabase db reset` on the local stack. Never
-- run it against a hosted project. The shared password is a public test value,
-- not a credential: these accounts exist only in a throwaway local database.
--
--   student.a@quad.test / quad-local-test
--   student.b@quad.test / quad-local-test
--   student.c@quad.test / quad-local-test   (third seat for pool race tests)
--   admin@quad.test     / quad-local-test   (app_metadata.role = admin, for analytics)

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('quad-local-test', extensions.gen_salt('bf')), now(),
  u.app_meta, '{}', now(), now(),
  '', '', '', '', '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-00000000000a'::uuid, 'student.a@quad.test'),
  ('b0000000-0000-4000-8000-00000000000b'::uuid, 'student.b@quad.test'),
  ('c0000000-0000-4000-8000-00000000000c'::uuid, 'student.c@quad.test'),
  ('ad000000-0000-4000-8000-0000000000ad'::uuid, 'admin@quad.test')
) as v (id, email)
cross join lateral (
  select v.id, v.email,
    case when v.email = 'admin@quad.test'
      then '{"provider":"email","providers":["email"],"role":"admin"}'
      else '{"provider":"email","providers":["email"]}' end::jsonb as app_meta
) as u
on conflict (id) do nothing;

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
)
select
  gen_random_uuid(), u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  now(), now(), now()
from auth.users u
where u.email in ('student.a@quad.test', 'student.b@quad.test', 'student.c@quad.test', 'admin@quad.test')
on conflict (provider_id, provider) do nothing;
