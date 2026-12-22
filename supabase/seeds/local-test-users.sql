-- LOCAL DEVELOPMENT ONLY. Simulated accounts for isolation, role and admin testing.
-- This file runs only through `supabase db reset` on the local stack (or by
-- hand against the local database). Never run it against a hosted project.
-- The shared password is a public test value, not a credential: these
-- accounts exist only in a throwaway local database.
--
--   student.a@quad.test  / quad-local-test   Quad Demo Campus
--   student.b@quad.test  / quad-local-test   Quad Demo Campus
--   student.c@quad.test  / quad-local-test   Quad Demo Campus (third seat for race tests)
--   student.d@quad.test  / quad-local-test   Quad North Campus (cross-campus tests)
--   admin@quad.test      / quad-local-test   admin, Quad Demo Campus; app_metadata.role = admin for platform analytics
--   ambassador@quad.test / quad-local-test   ambassador, Quad Demo Campus
--   moderator@quad.test  / quad-local-test   moderator, Quad Demo Campus
--   staff@quad.test      / quad-local-test   hub staff, Gate 2
--   vendor@quad.test     / quad-local-test   vendor, Midnight Biryani
--   admin2@quad.test     / quad-local-test   admin, Quad North Campus
--   staff2@quad.test     / quad-local-test   hub staff, North Gate
--
-- Roles come from quad_private.role_assignments, never from user metadata.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', v.id, 'authenticated', 'authenticated', v.email,
  extensions.crypt('quad-local-test', extensions.gen_salt('bf')), now(),
  case when v.email = 'admin@quad.test'
    then '{"provider":"email","providers":["email"],"role":"admin"}'
    else '{"provider":"email","providers":["email"]}' end::jsonb,
  jsonb_build_object('full_name', v.full_name), now(), now(),
  '', '', '', '', '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-00000000000a'::uuid, 'student.a@quad.test', 'Aarav Sharma'),
  ('b0000000-0000-4000-8000-00000000000b'::uuid, 'student.b@quad.test', 'Bhavna Iyer'),
  ('c0000000-0000-4000-8000-00000000000c'::uuid, 'student.c@quad.test', 'Chirag Mehta'),
  ('d0000000-0000-4000-8000-00000000000d'::uuid, 'student.d@quad.test', 'Diya Kapoor'),
  ('ad000000-0000-4000-8000-0000000000ad'::uuid, 'admin@quad.test', 'Campus Admin'),
  ('a1000000-0000-4000-8000-0000000000a1'::uuid, 'ambassador@quad.test', 'Campus Ambassador'),
  ('b1000000-0000-4000-8000-0000000000b1'::uuid, 'moderator@quad.test', 'Campus Moderator'),
  ('c1000000-0000-4000-8000-0000000000c1'::uuid, 'staff@quad.test', 'Hub Staff'),
  ('e1000000-0000-4000-8000-0000000000e1'::uuid, 'vendor@quad.test', 'Restaurant Vendor'),
  ('ad000000-0000-4000-8000-0000000000a2'::uuid, 'admin2@quad.test', 'North Admin'),
  ('c2000000-0000-4000-8000-0000000000c2'::uuid, 'staff2@quad.test', 'North Staff')
) as v (id, email, full_name)
on conflict (id) do nothing;

-- Display names for accounts created before names were seeded.
update auth.users u set raw_user_meta_data = u.raw_user_meta_data || jsonb_build_object('full_name', v.full_name)
from (values
  ('a0000000-0000-4000-8000-00000000000a'::uuid, 'Aarav Sharma'),
  ('b0000000-0000-4000-8000-00000000000b'::uuid, 'Bhavna Iyer'),
  ('c0000000-0000-4000-8000-00000000000c'::uuid, 'Chirag Mehta')
) as v (id, full_name)
where u.id = v.id and not (u.raw_user_meta_data ? 'full_name');

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
)
select
  gen_random_uuid(), u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  now(), now(), now()
from auth.users u
where u.email like '%@quad.test'
on conflict (provider_id, provider) do nothing;

insert into public.user_preferences (user_id, campus_id, hub_id)
values ('d0000000-0000-4000-8000-00000000000d', 'quad-north-campus', 'north-gate')
on conflict (user_id) do nothing;

insert into quad_private.role_assignments (user_id, role, campus_id, hub_id, restaurant_id) values
  ('ad000000-0000-4000-8000-0000000000ad', 'admin', 'quad-demo-campus', null, null),
  ('a1000000-0000-4000-8000-0000000000a1', 'ambassador', 'quad-demo-campus', null, null),
  ('b1000000-0000-4000-8000-0000000000b1', 'moderator', 'quad-demo-campus', null, null),
  ('c1000000-0000-4000-8000-0000000000c1', 'staff', 'quad-demo-campus', 'gate-2', null),
  ('e1000000-0000-4000-8000-0000000000e1', 'vendor', 'quad-demo-campus', null, 'midnight-biryani'),
  ('ad000000-0000-4000-8000-0000000000a2', 'admin', 'quad-north-campus', null, null),
  ('c2000000-0000-4000-8000-0000000000c2', 'staff', 'quad-north-campus', 'north-gate', null)
on conflict do nothing;
