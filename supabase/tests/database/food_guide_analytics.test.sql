-- Round 5 Food Guide records and administrator analytics.
-- Run with `supabase test db` on the seeded local stack. Everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

\set a '''a0000000-0000-4000-8000-00000000000a'''
\set b '''b0000000-0000-4000-8000-00000000000b'''
\set c '''c0000000-0000-4000-8000-00000000000c'''
\set admin '''ad000000-0000-4000-8000-0000000000ad'''

-- Isolate this transaction from earlier local activity.
delete from public.pools;
delete from public.food_guide_queries;
insert into auth.users (instance_id, id, aud, role, email)
  values ('00000000-0000-0000-0000-000000000000', :c, 'authenticated', 'authenticated', 'student.c@quad.test')
  on conflict (id) do nothing;

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;

-- ---------------------------------------------------------------- structure and privacy
select ok(
  (select count(*) from pg_tables where schemaname = 'public' and rowsecurity
     and tablename in ('food_guide_queries', 'food_guide_events')) = 2,
  'RLS is enabled on Food Guide tables');
select is(
  (select count(*)::int from information_schema.columns
     where table_schema = 'public' and table_name = 'food_guide_queries'
       and column_name in ('query', 'text', 'raw_query', 'prompt')),
  0, 'raw query text is never stored');
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.columns
     where table_schema = 'public' and table_name = 'menu_items'
       and column_name in ('category', 'filling', 'high_protein')),
  '{category,filling,high_protein}', 'menu items carry structured attributes');
select is(
  (select row(category, filling, high_protein)::text from public.menu_items where id = 'spicy-paneer-rice-bowl'),
  row('Rice bowls', true, true)::text, 'seeded attributes match the demo catalog');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$ select public.record_guide_query(gen_random_uuid(), 'gate-2', '{}', 1, 'rules', false) $$,
  '42501', null, 'anon cannot record searches');
select throws_ok($$ select public.campus_analytics('7d') $$, '42501', null, 'anon cannot read analytics');
reset role;

-- ---------------------------------------------------------------- recording searches
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select throws_ok($$ select * from public.food_guide_queries $$, '42501', null, 'no direct reads of searches');
select throws_ok($$ select * from public.food_guide_events $$, '42501', null, 'no direct reads of actions');
insert into ids values ('req_a1', gen_random_uuid());
insert into ids select 'qa1', public.record_guide_query((select id from ids where name = 'req_a1'), 'gate-2',
  '{"budgetPaise": 15000, "spicy": true}', 6, 'rules', false);
select is(
  public.record_guide_query((select id from ids where name = 'req_a1'), 'gate-2', '{}', 0, 'rules', false),
  (select id from ids where name = 'qa1'),
  'a retried search records once');
insert into ids select 'qa2', public.record_guide_query(gen_random_uuid(), 'gate-2', '{}', 2, 'sarvam', true);
select throws_ok(
  $$ select public.record_guide_query(gen_random_uuid(), 'gate-9', '{}', 1, 'rules', false) $$,
  'QA404', null, 'unknown hubs are rejected');
select throws_ok(
  $$ select public.record_guide_query(gen_random_uuid(), 'gate-2', '"text"', 1, 'rules', false) $$,
  '23514', null, 'intent must be a structured object');

-- ---------------------------------------------------------------- recording actions
select lives_ok(
  $$ select public.record_guide_event((select id from ids where name = 'qa1'), 'view_meal', 'masala-dosa') $$,
  'a student records an action on their own search');
select public.record_guide_event((select id from ids where name = 'qa1'), 'view_meal', 'masala-dosa');
select public.record_guide_event((select id from ids where name = 'qa1'), 'add_to_cart', 'masala-dosa');
select throws_ok(
  $$ select public.record_guide_event((select id from ids where name = 'qa1'), 'place_order', null) $$,
  'QA400', null, 'unknown actions are rejected');
select throws_ok(
  $$ select public.record_guide_event((select id from ids where name = 'qa1'), 'view_meal', 'no-such-dish') $$,
  'QA400', null, 'unknown dishes are rejected');
select throws_ok(
  $$ select public.campus_analytics('7d') $$, 'QA403', null, 'students cannot read analytics');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated',
  'user_metadata', json_build_object('role', 'admin'))::text, true);
select throws_ok(
  $$ select public.record_guide_event((select id from ids where name = 'qa1'), 'view_meal', null) $$,
  'QA441', null, 'students cannot add actions to another student''s search');
select throws_ok(
  $$ select public.campus_analytics('7d') $$, 'QA403', null, 'user_metadata cannot grant the admin role');
insert into ids select 'qb1', public.record_guide_query(gen_random_uuid(), 'gate-2', '{}', 3, 'rules', false);
insert into ids select 'qb2', public.record_guide_query(gen_random_uuid(), 'gate-2', '{}', 0, 'rules', false);
select public.record_guide_event((select id from ids where name = 'qb1'), 'review_pool', null);
select public.record_guide_event((select id from ids where name = 'qb1'), 'review_pool', null);
reset role;

select is(
  (select count(*)::int from public.food_guide_events), 3,
  'repeated actions are stored once per search, action and dish');

-- Per-student search limit.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select public.record_guide_query(gen_random_uuid(), 'gate-2', '{}', 1, 'rules', false) from generate_series(1, 30);
select throws_ok(
  $$ select public.record_guide_query(gen_random_uuid(), 'gate-2', '{}', 1, 'rules', false) $$,
  'QA429', null, 'more than 30 searches a minute are refused');
reset role;
delete from public.food_guide_queries where user_id = :c;

-- ---------------------------------------------------------------- analytics fixture
-- P1 locked and ordered (3 students), P2 expired, P3 past its deadline with 2 (effectively locked).
insert into ids values ('p1', gen_random_uuid()), ('p2', gen_random_uuid()), ('p3', gen_random_uuid());
insert into public.pools (id, restaurant_id, hub_id, status, capacity, participants, closes_at, created_at) values
  ((select id from ids where name = 'p1'), 'midnight-biryani', 'gate-2', 'LOCKED', 4, 3, now() - interval '20 minutes', now() - interval '30 minutes'),
  ((select id from ids where name = 'p2'), 'campus-dosa-co', 'gate-2', 'EXPIRED', 3, 1, now() - interval '5 minutes', now() - interval '10 minutes'),
  ((select id from ids where name = 'p3'), 'momo-junction', 'gate-2', 'OPEN', 3, 2, now() - interval '1 second', now() - interval '6 minutes');
insert into public.pool_members (pool_id, user_id, hub_id, status, joined_at)
  select (select id from ids where name = 'p1'), u, 'gate-2', 'ACTIVE', now() - interval '30 minutes' + make_interval(secs => s)
  from (values (:a::uuid, 0), (:b::uuid, 120), (:c::uuid, 300)) as v (u, s);
insert into public.pool_members (pool_id, user_id, hub_id, status, joined_at)
  select (select id from ids where name = 'p3'), u, 'gate-2', 'ACTIVE', now() - interval '6 minutes' + make_interval(secs => s)
  from (values (:a::uuid, 0), (:b::uuid, 60)) as v (u, s);

insert into public.checkouts (pool_id, restaurant_id, hub_id, status, confirm_deadline, created_at) values
  ((select id from ids where name = 'p1'), 'midnight-biryani', 'gate-2', 'CONFIRMED', now(), now() - interval '20 minutes'),
  ((select id from ids where name = 'p2'), 'campus-dosa-co', 'gate-2', 'AWAITING_PAYMENT', now() - interval '1 second', now() - interval '5 minutes');
insert into public.checkout_participants (pool_id, user_id, state)
  select (select id from ids where name = 'p1'), u, 'PAID' from unnest(array[:a::uuid, :b::uuid, :c::uuid]) as u;
insert into ids select 'o1', gen_random_uuid();
insert into public.orders (id, pool_id, quote_version, split_mode, created_at, preparing_at, dispatch_at, arrive_at, completed_at)
  values ((select id from ids where name = 'o1'), (select id from ids where name = 'p1'), 1, 'ITEMIZED',
          now() - interval '15 minutes', now() - interval '14 minutes', now() - interval '12 minutes',
          now() - interval '9 minutes', now() - interval '5 minutes');
insert into public.order_bags (order_id, participant_id, user_id, bag_tag, pickup_code, total_paise, payment_reference)
  select (select id from ids where name = 'o1'), cp.id, cp.user_id, 'Q-' || row_number() over (order by cp.user_id),
         '123456', 15000, 'SIM-' || cp.user_id
  from public.checkout_participants cp where cp.pool_id = (select id from ids where name = 'p1');

-- ---------------------------------------------------------------- analytics as admin
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :admin, 'role', 'authenticated',
  'app_metadata', json_build_object('role', 'admin'))::text, true);
create temporary table result on commit drop as select public.campus_analytics('7d') as value;
select is(
  (select value - 'series' - 'restaurants' - 'hubs' from result),
  '{"completedPooledOrders": 1, "consolidatedDeliveries": 1, "averagePoolSize": 3.00,
    "poolCompletionRate": 66.7, "estimatedSavingsPaise": 9000, "participatingStudents": 3,
    "averageFillSeconds": 180, "foodGuideSearches": 4, "recommendationActions": 3,
    "foodGuideActionRate": 50.0, "checkoutCompletionRate": 50.0, "cancellationRate": 50.0}'::jsonb,
  'every metric matches the fixture, including effective deadlines and deduplicated actions');
select is((select jsonb_array_length(value -> 'series') from result), 7, 'a seven-day series');
select is(
  (select value -> 'restaurants' from result) || (select value -> 'hubs' from result), '[]'::jsonb,
  'groups with fewer than three orders are suppressed');
select ok(
  (select value::text from result) !~ '(a0000000|b0000000|c0000000|123456|SIM-|budgetPaise)',
  'analytics never contains identities, pickup codes, payment references or search contents');
select throws_ok($$ select public.campus_analytics('1y') $$, 'QA400', null, 'unknown ranges are rejected');
reset role;

select * from finish();
rollback;
