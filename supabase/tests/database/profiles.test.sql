-- Student profiles: owner-only access, partial updates, conflicts, safe names
-- and notification preferences.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\set a '''a0000000-0000-4000-8000-00000000000a'''
\set b '''b0000000-0000-4000-8000-00000000000b'''

create function pg_temp.as_user(p_user text, p_meta jsonb default '{}')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (jsonb_build_object('sub', p_user, 'role', 'authenticated') || p_meta)::text, true);
  execute 'set local role authenticated';
end;
$$;

delete from public.student_profiles where user_id in (:a, :b);

select pg_temp.as_user(:a);
select is(public.get_profile() ->> 'version', '0', 'a new profile starts at version 0');
select is(public.get_profile() ->> 'language', 'en', 'language defaults to English');
select is(public.get_profile() ->> 'theme', 'system', 'theme defaults to system');
select is(public.update_profile('{"displayName": "Aarav S.", "theme": "dark"}', 0, gen_random_uuid()) ->> 'theme', 'dark', 'a partial update saves');
select is(public.get_profile() ->> 'displayName', 'Aarav S.', 'the name is kept');
select is(public.update_profile('{"language": "hi"}', 1, gen_random_uuid()) ->> 'displayName', 'Aarav S.',
  'a later partial update leaves other fields unchanged');
select throws_ok($$ select public.update_profile('{"theme": "light"}', 1, gen_random_uuid()) $$, 'QA409', null,
  'a stale version is a conflict');
select throws_ok($$ select public.update_profile('{"role": "admin"}', 2, gen_random_uuid()) $$, 'QA400', null,
  'a role cannot be set through the profile');
select throws_ok($$ select public.update_profile('{"displayName": "Campus Admin"}', 2, gen_random_uuid()) $$, 'QA400', null,
  'role-like display names are rejected');
select throws_ok($$ select public.update_profile('{"avatarId": "avatar-12"}', 2, gen_random_uuid()) $$, 'QA400', null,
  'unknown avatars are rejected');
select is(public.update_profile('{"hubId": "tiss-new-hostel-5"}', 2, gen_random_uuid()) ->> 'campusId', 'tiss-new',
  'choosing a hub sets its campus');
select throws_ok($$ select public.update_profile('{"campusId": "tiss-main", "hubId": "tiss-new-gate"}', 3, gen_random_uuid()) $$,
  'QA404', null, 'a hub on another campus is refused');
select is(public.my_roles() -> 'roles', '[]'::jsonb, 'a profile never grants a role');
reset role;

select pg_temp.as_user(:b);
select is(public.get_profile() ->> 'displayName', null, 'another student cannot see the profile');
select is((select count(*)::int from public.student_profiles), 0, 'direct reads return only the caller''s row');
reset role;

-- Notification preferences are honoured.
select pg_temp.as_user(:a);
select public.update_profile('{"notifications": {"reservationUpdates": false}}', 3, gen_random_uuid());
reset role;
select quad_private.notify(:a, 'reservation_delay', 'Late', 'Late', '/zero-wait', 'test:a');
select quad_private.notify(:a, 'order_adjustment', 'Removed', 'Removed', '/orders', 'test:b');
select is((select count(*)::int from public.notifications where user_id = :a and dedupe_key like 'test:%'), 1,
  'a disabled category is skipped while others still arrive');

select * from finish();
rollback;
