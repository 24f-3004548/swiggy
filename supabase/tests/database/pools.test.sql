-- Round 3 pool membership, deadlines, Pulse privacy and RLS.
-- Run with `supabase test db` on the seeded local stack. Everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

\set a '''a0000000-0000-4000-8000-00000000000a'''
\set b '''b0000000-0000-4000-8000-00000000000b'''
\set c '''c0000000-0000-4000-8000-00000000000c'''

-- Start from a clean slate for the test students inside this transaction.
delete from public.pools p using public.pool_members m
  where m.pool_id = p.id and m.user_id in (:a, :b, :c);
delete from public.carts where user_id in (:a, :b, :c);
delete from public.pulse_events;
insert into auth.users (instance_id, id, aud, role, email)
  values ('00000000-0000-0000-0000-000000000000', :c, 'authenticated', 'authenticated', 'student.c@quad.test')
  on conflict (id) do nothing;

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;

-- ---------------------------------------------------------------- structure
select ok(
  (select count(*) from pg_tables where schemaname = 'public'
     and tablename in ('pools', 'pool_members', 'pool_requests', 'pulse_events') and rowsecurity) = 4,
  'RLS is enabled on every round 3 table');
select is(
  (select count(*)::int from information_schema.columns
     where table_schema = 'public' and table_name in ('pools', 'pulse_events')
       and column_name in ('user_id', 'created_by', 'email')),
  0, 'pool summaries and pulse events carry no student identity');
select ok(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'pools'),
  'pools are published for Realtime invalidation');
select ok(
  not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                and tablename in ('pool_members', 'pool_requests', 'carts', 'cart_items')),
  'private tables are not published');

-- ---------------------------------------------------------------- anon
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.pools $$, '42501', null, 'anon cannot read pools');
select throws_ok($$ select * from public.pulse_events $$, '42501', null, 'anon cannot read pulse');
select throws_ok($$ select public.list_pools('gate-2') $$, '42501', null, 'anon cannot list pools');
select throws_ok(
  $$ select public.create_pool('midnight-biryani', 'gate-2', 2, 10, gen_random_uuid()) $$,
  '42501', null, 'anon cannot create pools');
reset role;

-- ---------------------------------------------------------------- A creates
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);

insert into ids values ('r1', gen_random_uuid());
insert into ids
  select 'pool1', (public.create_pool('midnight-biryani', 'gate-2', 2, 10,
                     (select id from ids where name = 'r1')) -> 'pool' ->> 'id')::uuid;

select is(
  public.get_pool((select id from ids where name = 'pool1')) -> 'pool'
    #- '{id}' #- '{closesAt}',
  '{"hubId": "gate-2", "simulated": false, "checkoutStatus": null, "status": "OPEN", "joined": true, "canJoin": false, "version": 1,
    "capacity": 2, "participants": 1, "restaurantId": "midnight-biryani"}'::jsonb,
  'creator is the first member');
select ok(
  (select closes_at between now() + interval '9 minutes 59 seconds' and now() + interval '10 minutes 1 second'
     from public.pools where id = (select id from ids where name = 'pool1')),
  'deadline uses server time');
select is(
  public.create_pool('midnight-biryani', 'gate-2', 2, 10, (select id from ids where name = 'r1'))
    #>> '{pool,id}',
  (select id::text from ids where name = 'pool1'),
  'retrying create with the same request returns the same pool');
select is((select count(*)::int from public.pool_members), 1, 'retry did not add a membership');

select throws_ok(
  $$ select public.create_pool('night-owl-rolls', 'gate-2', 3, 5, gen_random_uuid()) $$,
  'QA432', null, 'one open pool per student per hub');
select throws_ok(
  $$ select public.join_pool((select id from ids where name = 'pool1'), 1, (select id from ids where name = 'r1')) $$,
  'QA433', null, 'a request ID cannot be reused for another action');
select throws_ok(
  $$ select public.create_pool('midnight-biryani', 'gate-2', 9, 10, gen_random_uuid()) $$,
  'QA400', null, 'capacity above 8 is rejected');
select throws_ok(
  $$ select public.create_pool('midnight-biryani', 'gate-2', 2, 7, gen_random_uuid()) $$,
  'QA400', null, 'durations other than 5, 10 or 15 are rejected');
select throws_ok(
  $$ select public.create_pool('midnight-biryani', 'hostel-b', 2, 10, gen_random_uuid()) $$,
  'QA423', null, 'restaurant must serve the hub');
select throws_ok(
  $$ select public.create_pool('no-such-place', 'gate-2', 2, 10, gen_random_uuid()) $$,
  'QA406', null, 'unknown restaurants are rejected');
select throws_ok(
  $$ select public.join_pool(gen_random_uuid(), 1, gen_random_uuid()) $$,
  'QA405', null, 'unknown pools are rejected');

-- Direct writes are not granted.
select throws_ok($$ update public.pools set participants = 0 $$, '42501', null, 'no direct pool updates');
select throws_ok(
  $$ insert into public.pool_members (pool_id, user_id, hub_id, status)
       values ((select id from ids where name = 'pool1'), auth.uid(), 'gate-2', 'ACTIVE') $$,
  '42501', null, 'no direct membership inserts');
select throws_ok($$ select * from public.pool_requests $$, '42501', null, 'request log is private');
select throws_ok(
  $$ insert into public.pulse_events (hub_id, restaurant_id, participants) values ('gate-2', 'green-tiffin', 9) $$,
  '42501', null, 'no direct pulse writes');
reset role;

-- ---------------------------------------------------------------- B joins
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);

select is((select count(*)::int from public.pool_members), 0, 'B cannot see A''s membership');
select ok((select count(*) from public.pools) >= 1, 'B can read aggregate pool summaries');
select is(
  public.list_pools('gate-2') #> '{pools,0}' #- '{id}' #- '{closesAt}',
  '{"hubId": "gate-2", "simulated": false, "checkoutStatus": null, "status": "OPEN", "joined": false, "canJoin": true, "version": 1,
    "capacity": 2, "participants": 1, "restaurantId": "midnight-biryani"}'::jsonb,
  'B sees an aggregate summary and can join');

select public.replace_cart('gate-2', 0, '[{"itemId":"masala-dosa","quantity":2}]'::jsonb);
select is(
  (public.list_pools('gate-2') #>> '{pools,0,canJoin}')::boolean, false,
  'an incompatible cart hides the join option');
select throws_ok(
  $$ select public.join_pool((select id from ids where name = 'pool1'), 1, gen_random_uuid()) $$,
  'QA425', null, 'joining with another restaurant''s cart is rejected');

select public.replace_cart('gate-2', 1, '[{"itemId":"spicy-paneer-rice-bowl","quantity":1}]'::jsonb);
select throws_ok(
  $$ select public.join_pool((select id from ids where name = 'pool1'), 99, gen_random_uuid()) $$,
  'QA409', null, 'stale pool version is rejected');

insert into ids values ('rb', gen_random_uuid());
select is(
  public.join_pool((select id from ids where name = 'pool1'), 1, (select id from ids where name = 'rb'))
    #> '{pool}' #- '{id}' #- '{closesAt}',
  '{"hubId": "gate-2", "simulated": false, "checkoutStatus": null, "status": "OPEN", "joined": true, "canJoin": false, "version": 2,
    "capacity": 2, "participants": 2, "restaurantId": "midnight-biryani"}'::jsonb,
  'B joins: two participants, version 2');
select is(
  public.join_pool((select id from ids where name = 'pool1'), 1, (select id from ids where name = 'rb'))
    #>> '{pool,participants}',
  '2', 'retrying the same join does not double count');
select is(
  public.join_pool((select id from ids where name = 'pool1'), 2, gen_random_uuid()) #>> '{pool,participants}',
  '2', 'a fresh join while already a member is a no-op');

select throws_ok(
  $$ select public.replace_cart('gate-2', 2, '[{"itemId":"masala-dosa","quantity":1}]'::jsonb) $$,
  'QA425', null, 'cart cannot switch restaurant while in a pool');
select is(
  public.replace_cart('gate-2', 2, '[{"itemId":"veg-dum-biryani","quantity":1}]'::jsonb) ->> 'restaurantId',
  'midnight-biryani', 'cart can change within the pool restaurant');
select is(
  public.replace_cart('gate-2', 3, '[]'::jsonb) ->> 'version', '4', 'cart can be emptied while in a pool');
select public.replace_cart('gate-2', 4, '[{"itemId":"spicy-paneer-rice-bowl","quantity":3}]'::jsonb);
reset role;

-- ---------------------------------------------------------------- C and capacity
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select public.join_pool((select id from ids where name = 'pool1'), 2, gen_random_uuid()) $$,
  'QA430', null, 'a full pool rejects new members');
select is(
  (public.get_pool((select id from ids where name = 'pool1')) #>> '{pool,canJoin}')::boolean, false,
  'full pools hide the join option');
select is((select count(*)::int from public.carts), 0, 'C sees no other student''s cart');
reset role;

-- ---------------------------------------------------------------- B leaves
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
insert into ids values ('rl', gen_random_uuid());
select throws_ok(
  $$ select public.leave_pool((select id from ids where name = 'pool1'), 1, gen_random_uuid()) $$,
  'QA409', null, 'stale leave is rejected');
select is(
  public.leave_pool((select id from ids where name = 'pool1'), 2, (select id from ids where name = 'rl'))
    #> '{pool}' #- '{id}' #- '{closesAt}',
  '{"hubId": "gate-2", "simulated": false, "checkoutStatus": null, "status": "OPEN", "joined": false, "canJoin": true, "version": 3,
    "capacity": 2, "participants": 1, "restaurantId": "midnight-biryani"}'::jsonb,
  'full pools allow departures and reopen a seat');
select is(
  public.leave_pool((select id from ids where name = 'pool1'), 2, (select id from ids where name = 'rl'))
    #>> '{pool,participants}',
  '1', 'retrying the same leave is a no-op');
select is(
  (select jsonb_agg(jsonb_build_object('item', ci.item_id, 'qty', ci.quantity))
     from public.cart_items ci join public.carts c on c.id = ci.cart_id where c.hub_id = 'gate-2'),
  '[{"item": "spicy-paneer-rice-bowl", "qty": 3}]'::jsonb,
  'leaving preserves the private cart');
select is(
  public.replace_cart('gate-2', 5, '[{"itemId":"masala-dosa","quantity":1}]'::jsonb) ->> 'restaurantId',
  'campus-dosa-co', 'after leaving, the cart can change restaurant');
reset role;

-- ---------------------------------------------------------------- last departure cancels
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.leave_pool((select id from ids where name = 'pool1'), 3, gen_random_uuid()) #>> '{pool,status}',
  'CANCELLED', 'last departure cancels the pool');
select throws_ok(
  $$ select public.join_pool((select id from ids where name = 'pool1'), 4, gen_random_uuid()) $$,
  'QA431', null, 'cancelled pools cannot be joined');

-- A starts a three-seat Dosa pool for the deadline tests.
insert into ids
  select 'pool2', (public.create_pool('campus-dosa-co', 'gate-2', 3, 5, gen_random_uuid()) #>> '{pool,id}')::uuid;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select public.join_pool((select id from ids where name = 'pool2'), 1, gen_random_uuid());
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select is(
  public.join_pool((select id from ids where name = 'pool2'), 2, gen_random_uuid()) #>> '{pool,participants}',
  '3', 'third student joins');
reset role;

select is(
  (select count(*)::int from public.pulse_events
     where restaurant_id = 'campus-dosa-co' and participants = 3 and occurred_at > now() - interval '1 minute'),
  1, 'reaching three participants emits one aggregate pulse event');
select is(
  (select count(*)::int from public.pulse_events
     where restaurant_id = 'midnight-biryani' and occurred_at > now() - interval '1 minute'),
  0, 'pools below three never appear in pulse');

-- ---------------------------------------------------------------- deadlines
-- Move the deadline into the past, as if time had passed.
update public.pools set closes_at = now() - interval '1 second' where id = (select id from ids where name = 'pool2');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select is(
  public.get_pool((select id from ids where name = 'pool2')) #> '{pool}' #- '{id}' #- '{closesAt}',
  '{"hubId": "gate-2", "simulated": false, "checkoutStatus": "AWAITING_CONFIRMATION", "status": "LOCKED", "joined": true, "canJoin": false, "version": 4,
    "capacity": 3, "participants": 3, "restaurantId": "campus-dosa-co"}'::jsonb,
  'at the deadline a pool of two or more locks');
select throws_ok(
  $$ select public.leave_pool((select id from ids where name = 'pool2'), 4, gen_random_uuid()) $$,
  'QA431', null, 'locked membership cannot change');
select ok(
  (public.create_pool('green-tiffin', 'gate-2', 2, 5, gen_random_uuid()) #>> '{pool,participants}') = '1',
  'a locked pool no longer blocks a new open pool at the hub');
insert into ids
  select 'pool3', p.id from public.pools p
  where p.restaurant_id = 'green-tiffin' and p.status = 'OPEN' order by p.created_at desc limit 1;
reset role;

update public.pools set closes_at = now() - interval '1 second' where id = (select id from ids where name = 'pool3');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select is(
  public.list_pools('gate-2') -> 'pools' @> jsonb_build_array(jsonb_build_object(
    'id', (select id from ids where name = 'pool3'), 'status', 'EXPIRED', 'participants', 1)),
  true, 'at the deadline a single-member pool expires, and stays visible to its member');
reset role;

select * from finish();
rollback;
