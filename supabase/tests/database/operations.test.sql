-- Rounds 6–8: roles, Zero-Wait, routines, social safety, staff pickup, vendor
-- and administration. Run with `supabase test db` on the seeded local stack.
-- Everything rolls back. Concurrency races are exercised over HTTP in
-- supabase/scripts/operations-smoke.mjs.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\set a '''a0000000-0000-4000-8000-00000000000a'''
\set b '''b0000000-0000-4000-8000-00000000000b'''
\set c '''c0000000-0000-4000-8000-00000000000c'''
\set d '''d0000000-0000-4000-8000-00000000000d'''
\set admin '''ad000000-0000-4000-8000-0000000000ad'''
\set admin2 '''ad000000-0000-4000-8000-0000000000a2'''
\set amb '''a1000000-0000-4000-8000-0000000000a1'''
\set mod '''b1000000-0000-4000-8000-0000000000b1'''
\set staff '''c1000000-0000-4000-8000-0000000000c1'''
\set staff2 '''c2000000-0000-4000-8000-0000000000c2'''
\set vendor '''e1000000-0000-4000-8000-0000000000e1'''

-- Test-only readers (rolled back with the test). Students cannot read these
-- tables directly, which is the point; the tests still need current versions.
create schema quad_test;
grant usage on schema quad_test to authenticated, anon;
create function quad_test.version_of(p_table text, p_key text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  execute format('select version from public.%I where %s = $1', p_table, case p_table
    when 'social_profiles' then 'user_id::text'
    when 'feature_flags' then 'campus_id || '':'' || key'
    else 'id::text' end) into v using p_key;
  return v;
end;
$$;
create function quad_test.social_id_of(p_user uuid)
returns uuid language sql security definer set search_path = '' as $$
  select social_id from public.social_profiles where user_id = p_user
$$;
grant execute on all functions in schema quad_test to authenticated;

create temporary table ids (name text primary key, id text) on commit drop;
grant all on ids to authenticated, anon;

create function pg_temp.as_user(p_user text, p_meta jsonb default '{}')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    (jsonb_build_object('sub', p_user, 'role', 'authenticated') || p_meta)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- Isolate from earlier local activity.
delete from public.scheduled_reservations where true;
delete from public.service_windows where true;
delete from public.routines where true;
delete from public.notifications where true;
delete from public.dining_participants where true;
delete from public.circle_members where true;
delete from public.social_reports where true;
delete from public.social_blocks where true;
delete from public.social_profiles where true;
update public.dining_events set joined_count = 0, hidden = false where true;
update public.feature_flags set status = 'on' where key <> 'staff_pickup';
insert into public.user_preferences (user_id, campus_id, hub_id) values
  (:a, 'quad-demo-campus', 'gate-2'), (:b, 'quad-demo-campus', 'gate-2'), (:c, 'quad-demo-campus', 'gate-2')
  on conflict (user_id) do nothing;

-- ================================================================ structure and privacy
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'every public table has row level security');
select is(
  (select count(*)::int from information_schema.role_table_grants
     where table_schema = 'public' and grantee in ('anon', 'authenticated')
       and table_name in ('scheduled_reservations', 'service_windows', 'routines', 'notifications', 'social_profiles',
                          'social_blocks', 'social_reports', 'report_audit', 'dining_participants', 'circle_members',
                          'order_adjustments', 'incidents', 'fee_rules', 'feature_flags', 'hub_feedback')),
  0, 'new tables have no direct client grants');
select is(
  (select count(*)::int from information_schema.columns
     where table_schema = 'public' and table_name = 'order_bags' and column_name = 'pickup_code'),
  0, 'pickup codes are no longer stored');
select ok(
  not has_schema_privilege('authenticated', 'quad_private', 'usage') or
  not has_table_privilege('authenticated', 'quad_private.role_assignments', 'select'),
  'role assignments are not readable by clients');
select ok(
  not has_function_privilege('authenticated', 'public.run_maintenance()', 'execute'),
  'clients cannot run maintenance');

-- ================================================================ roles
select pg_temp.as_user(:staff);
select is(public.my_roles() -> 'roles', '["staff"]'::jsonb, 'staff role comes from the assignment');
select is(public.my_roles() -> 'hubIds', '["gate-2"]'::jsonb, 'staff scope is the assigned hub');
reset role;
select pg_temp.as_user(:b, '{"user_metadata": {"role": "admin"}, "app_metadata": {}}');
select is(public.my_roles() -> 'roles', '[]'::jsonb, 'user_metadata grants nothing');
select throws_ok($$ select public.admin_list('hubs', null, null, null, null, 1, 20) $$, 'QA403', null,
  'a student cannot list admin rows');
reset role;

-- ================================================================ Zero-Wait
-- A tiny window for capacity tests, two hours ahead.
insert into public.service_windows (id, campus_id, restaurant_id, hub_id, starts_at, ends_at, prep_capacity, rider_capacity)
values
  ('00000000-0000-4000-8000-0000000000f1', 'quad-demo-campus', 'campus-dosa-co', 'gate-2',
   now() + interval '2 hours', now() + interval '2 hours 15 minutes', 1, 5),
  ('00000000-0000-4000-8000-0000000000f2', 'quad-demo-campus', 'campus-dosa-co', 'gate-2',
   now() + interval '2 hours 15 minutes', now() + interval '2 hours 30 minutes', 3, 2);

select pg_temp.as_user(:a);
select ok(jsonb_array_length(public.list_slots('gate-2', 'campus-dosa-co', (now() at time zone 'Asia/Kolkata')::date + 1) -> 'slots') > 0,
  'tomorrow''s windows are generated on first read');
select throws_ok($$ select public.list_slots('gate-2', 'campus-dosa-co', (now() at time zone 'Asia/Kolkata')::date + 9) $$, 'QA400', null,
  'dates beyond seven days are rejected');
select throws_ok($$ select public.list_slots('hostel-b', 'campus-dosa-co', (now() at time zone 'Asia/Kolkata')::date) $$, 'QA423', null,
  'a restaurant that does not serve the hub has no windows');
insert into ids values ('req_r1', gen_random_uuid()::text);
insert into ids select 'r1', public.reserve_window('00000000-0000-4000-8000-0000000000f1', 'gate-2', 'campus-dosa-co',
  '[{"itemId": "masala-dosa", "quantity": 2}]', (select id::uuid from ids where name = 'req_r1')) -> 'reservation' ->> 'id';
select is(
  public.reserve_window('00000000-0000-4000-8000-0000000000f1', 'gate-2', 'campus-dosa-co',
    '[{"itemId": "masala-dosa", "quantity": 2}]', (select id::uuid from ids where name = 'req_r1')) -> 'reservation' ->> 'id',
  (select id from ids where name = 'r1'), 'a retried reservation returns the same reservation');
select is(
  (public.get_reservation((select id::uuid from ids where name = 'r1')) -> 'reservation' -> 'totals' ->> 'totalPaise')::int,
  (select 2 * (m.price_paise + m.packaging_paise + m.tax_paise) + 4000 from public.menu_items m where m.id = 'masala-dosa'),
  'the total is computed from catalog prices plus solo delivery');
select throws_ok($$ select public.reserve_window('00000000-0000-4000-8000-0000000000f2', 'gate-2', 'campus-dosa-co',
    '[{"itemId": "masala-dosa", "quantity": 1, "pricePaise": 1}]', gen_random_uuid()) $$, 'QA400', null,
  'client prices are rejected');
select throws_ok($$ select public.reserve_window('00000000-0000-4000-8000-0000000000f2', 'gate-2', 'campus-dosa-co',
    '[{"itemId": "mutton-biryani", "quantity": 1}]', gen_random_uuid()) $$, 'QA421', null,
  'items from another restaurant are rejected');
reset role;

select is((select reserved from public.service_windows where id = '00000000-0000-4000-8000-0000000000f1'), 1,
  'one seat is reserved once');
select pg_temp.as_user(:b);
select is(
  public.reserve_window('00000000-0000-4000-8000-0000000000f1', 'gate-2', 'campus-dosa-co',
    '[{"itemId": "masala-dosa", "quantity": 1}]', gen_random_uuid()) ->> 'outcome',
  'slot_full', 'the last seat cannot be sold twice');
select ok(
  (select bool_and((s ->> 'id') <> '00000000-0000-4000-8000-0000000000f1')
   from jsonb_array_elements(public.reserve_window('00000000-0000-4000-8000-0000000000f1', 'gate-2', 'campus-dosa-co',
    '[{"itemId": "masala-dosa", "quantity": 1}]', gen_random_uuid()) -> 'alternatives') s),
  'a full window offers other windows');
select throws_ok($$ select public.get_reservation((select id::uuid from ids where name = 'r1')) $$, 'QA455', null,
  'another student cannot read the reservation');
select throws_ok($$ select public.cancel_reservation((select id::uuid from ids where name = 'r1'), 1, gen_random_uuid()) $$,
  'QA455', null, 'another student cannot cancel it');
reset role;

-- Delay past the window: the student gets a held seat and must choose.
select pg_temp.as_user(:vendor);
select throws_ok($$ select public.delay_window('00000000-0000-4000-8000-0000000000f1', 30, 'Rush', 1, gen_random_uuid()) $$,
  'QA403', null, 'a vendor cannot delay another restaurant''s window');
reset role;
select pg_temp.as_user(:admin);
select is(
  public.delay_window('00000000-0000-4000-8000-0000000000f1', 20, 'Kitchen rush',
    quad_test.version_of('service_windows', ('00000000-0000-4000-8000-0000000000f1')::text), gen_random_uuid()) ->> 'status',
  'delayed', 'an admin delays the window');
reset role;
select is((select proposed_window_id from public.scheduled_reservations where id = (select id::uuid from ids where name = 'r1')),
  '00000000-0000-4000-8000-0000000000f2'::uuid, 'a seat is held in the next window');
select is((select reserved from public.service_windows where id = '00000000-0000-4000-8000-0000000000f2'), 1,
  'the held seat counts against capacity');
select is((select window_id from public.scheduled_reservations where id = (select id::uuid from ids where name = 'r1')),
  '00000000-0000-4000-8000-0000000000f1'::uuid, 'nothing moves without the student');
select is((select count(*)::int from public.notifications where user_id = :a and kind in ('reservation_delay', 'reservation_change')),
  2, 'the student is told about the delay and the proposal');

select pg_temp.as_user(:a);
select is(public.get_reservation((select id::uuid from ids where name = 'r1')) -> 'reservation' ->> 'status', 'delayed',
  'the reservation shows the delay');
select throws_ok($$ select public.respond_reservation((select id::uuid from ids where name = 'r1'), true, 1, gen_random_uuid()) $$,
  'QA409', null, 'a stale version is rejected');
select is(
  public.respond_reservation((select id::uuid from ids where name = 'r1'), true,
    quad_test.version_of('scheduled_reservations', ((select id::uuid from ids where name = 'r1'))::text),
    gen_random_uuid()) -> 'reservation' -> 'slot' ->> 'id',
  '00000000-0000-4000-8000-0000000000f2', 'accepting moves the reservation into the held window');
reset role;
select is((select reserved from public.service_windows where id = '00000000-0000-4000-8000-0000000000f1'), 0,
  'the original seat is released');
select pg_temp.as_user(:a);
select is(
  public.cancel_reservation((select id::uuid from ids where name = 'r1'),
    quad_test.version_of('scheduled_reservations', ((select id::uuid from ids where name = 'r1'))::text),
    gen_random_uuid()) -> 'reservation' ->> 'status',
  'cancelled', 'the student cancels before preparation');
reset role;
select is((select reserved from public.service_windows where id = '00000000-0000-4000-8000-0000000000f2'), 0,
  'cancelling releases capacity');
select is((select refunded_paise = total_paise from public.scheduled_reservations where id = (select id::uuid from ids where name = 'r1')),
  true, 'a cancellation records a full simulated refund');

-- Declining a proposal cancels with a refund and releases both windows.
update public.service_windows set delay_minutes = 0, version = version + 1
  where id in ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2');
select pg_temp.as_user(:c);
insert into ids select 'r2', public.reserve_window('00000000-0000-4000-8000-0000000000f1', 'gate-2', 'campus-dosa-co',
  '[{"itemId": "masala-dosa", "quantity": 1}]', gen_random_uuid()) -> 'reservation' ->> 'id';
reset role;
select pg_temp.as_user(:admin);
select lives_ok($$ select public.delay_window('00000000-0000-4000-8000-0000000000f1', 30, 'Gas outage',
  quad_test.version_of('service_windows', ('00000000-0000-4000-8000-0000000000f1')::text), gen_random_uuid()) $$,
  'a second delay proposes again');
reset role;
select pg_temp.as_user(:c);
select is(
  public.respond_reservation((select id::uuid from ids where name = 'r2'), false,
    quad_test.version_of('scheduled_reservations', ((select id::uuid from ids where name = 'r2'))::text),
    gen_random_uuid()) -> 'reservation' ->> 'status',
  'cancelled', 'declining cancels the reservation');
reset role;
select is(
  (select sum(reserved)::int from public.service_windows
   where id in ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2')),
  0, 'declining releases both seats');

-- Once preparation starts, cancelling is refused.
update public.service_windows set delay_minutes = 0 where id = '00000000-0000-4000-8000-0000000000f2';
select pg_temp.as_user(:b);
insert into ids select 'r3', public.reserve_window('00000000-0000-4000-8000-0000000000f2', 'gate-2', 'campus-dosa-co',
  '[{"itemId": "masala-dosa", "quantity": 1}]', gen_random_uuid()) -> 'reservation' ->> 'id';
reset role;
update public.service_windows
  set starts_at = now() - interval '1 minute', ends_at = now() + interval '14 minutes'
  where id = '00000000-0000-4000-8000-0000000000f2';
select pg_temp.as_user(:b);
select throws_ok($$ select public.cancel_reservation((select id::uuid from ids where name = 'r3'),
    quad_test.version_of('scheduled_reservations', ((select id::uuid from ids where name = 'r3'))::text), gen_random_uuid()) $$,
  'QA456', null, 'a reservation being prepared cannot be cancelled');
select ok(public.get_reservation((select id::uuid from ids where name = 'r3')) -> 'reservation' ->> 'pickupCode' ~ '^[0-9]{6}$',
  'the owner sees a six-digit code once the window opens');
reset role;

-- ================================================================ routines
select pg_temp.as_user(:a);
insert into ids select 'rt1', public.create_routine('Lunch', 'lunch_break', '[0,1,2,3,4,5,6]', '23:59',
  'campus-dosa-co', 'gate-2', '{"enabled": true, "minutesBefore": 60}', gen_random_uuid()) ->> 'id';
select is(jsonb_array_length(public.list_routines() -> 'routines' -> 0 -> 'upcoming'), 5, 'five upcoming occurrences');
select throws_ok($$ select public.create_routine('Bad', 'custom', '[1,1]', '12:00', 'campus-dosa-co', 'gate-2', null, gen_random_uuid()) $$,
  'QA462', null, 'duplicate weekdays are rejected');
select throws_ok($$ select public.create_routine('Bad', 'custom', '[1]', '25:00', 'campus-dosa-co', 'gate-2', null, gen_random_uuid()) $$,
  'QA462', null, 'invalid times are rejected');
select throws_ok($$ select public.update_routine((select id::uuid from ids where name = 'rt1'), '{"autoOrder": true}', 1, gen_random_uuid()) $$,
  'QA400', null, 'unknown routine fields are rejected');
reset role;
select pg_temp.as_user(:b);
select throws_ok($$ select public.skip_routine((select id::uuid from ids where name = 'rt1'), (now() at time zone 'Asia/Kolkata')::date + 1, true, 1, gen_random_uuid()) $$,
  'QA460', null, 'another student cannot change the routine');
reset role;

-- Reminder due now: the routine time is within the next hour.
update public.routines set local_time = ((now() + interval '30 minutes') at time zone 'Asia/Kolkata')::time
  where id = (select id::uuid from ids where name = 'rt1');
create temporary table counts on commit drop as
  select (select count(*) from public.orders) as orders, (select count(*) from public.scheduled_reservations) as reservations,
         (select count(*) from public.checkout_payments) as payments;
select is(quad_private.process_reminders(null) + quad_private.process_reminders(null), 1, 'a due reminder is sent once');
select is((select count(*)::int from public.notifications where user_id = :a and kind = 'routine_reminder'), 1,
  'repeated processing does not duplicate reminders');
select ok(
  (select orders = (select count(*) from public.orders) and reservations = (select count(*) from public.scheduled_reservations)
          and payments = (select count(*) from public.checkout_payments) from counts),
  'reminders never create orders, reservations or payments');
update public.routines set status = 'paused' where id = (select id::uuid from ids where name = 'rt1');
delete from public.notifications where user_id = :a and kind = 'routine_reminder';
select is(quad_private.process_reminders(null), 0, 'paused routines send no reminders');

-- ================================================================ social safety
select pg_temp.as_user(:a);
select is(public.get_social_settings() ->> 'discoverable', 'false', 'discovery is opt-in');
select ok(jsonb_array_length(public.list_dining_events('gate-2') -> 'events') > 0, 'meals are listed at the hub');
select public.update_social_settings('{"discoverable": true, "openSeatVisible": true, "showInCircles": true}',
  quad_test.version_of('social_profiles', (:a)::text), gen_random_uuid());
select public.join_dining_event('gate-2-lunch-d1', gen_random_uuid());
select public.circle_action('green-plates', 'gate-2', 'join', gen_random_uuid());
reset role;

select pg_temp.as_user(:b);
select public.update_social_settings('{"discoverable": true, "openSeatVisible": true}',
  quad_test.version_of('social_profiles', (:b)::text), gen_random_uuid());
select is(
  public.get_dining_event('gate-2-lunch-d1') -> 'event' -> 'openSeat' -> 'attendees' -> 0 ->> 'displayName', 'Aarav S.',
  'an opted-in attendee appears as First L.');
select ok(
  (public.get_dining_event('gate-2-lunch-d1')::text) !~ '(a0000000|student\.a|@quad\.test)',
  'no account ids or emails appear in event data');
select public.block_person(quad_test.social_id_of(:a), gen_random_uuid());
select is(jsonb_array_length(public.get_dining_event('gate-2-lunch-d1') -> 'event' -> 'openSeat' -> 'attendees'), 0,
  'a blocked person is hidden from the blocker');
reset role;
select pg_temp.as_user(:a);
select public.join_dining_event('chai-circle-d1', gen_random_uuid());
reset role;
select pg_temp.as_user(:c);
select public.update_social_settings('{"discoverable": true, "openSeatVisible": true}',
  quad_test.version_of('social_profiles', (:c)::text), gen_random_uuid());
select public.join_dining_event('gate-2-lunch-d1', gen_random_uuid());
reset role;
select pg_temp.as_user(:a);
select is(jsonb_array_length(public.get_dining_event('gate-2-lunch-d1') -> 'event' -> 'openSeat' -> 'attendees'), 1,
  'others still appear');
select public.update_social_settings('{"discoverable": false}', quad_test.version_of('social_profiles', (:a)::text), gen_random_uuid());
reset role;
select pg_temp.as_user(:c);
select is(jsonb_array_length(public.get_dining_event('gate-2-lunch-d1') -> 'event' -> 'openSeat' -> 'attendees'), 0,
  'withdrawing visibility removes a person from every listing at once');
reset role;
select is(quad_private.circle_count('green-plates'), null, 'circle counts below three are suppressed');

-- Capacity, cross-campus and the flag.
update public.dining_events set capacity = 2 where id = 'gate-2-lunch-d1';
select pg_temp.as_user(:b);
select throws_ok($$ select public.join_dining_event('gate-2-lunch-d1', gen_random_uuid()) $$, 'QA472', null, 'a full meal refuses joins');
reset role;
select pg_temp.as_user(:a);
select is((public.leave_dining_event('gate-2-lunch-d1', gen_random_uuid()) -> 'event' ->> 'seatsLeft')::int, 1, 'leaving frees a seat');
select is((public.leave_dining_event('gate-2-lunch-d1', gen_random_uuid()) -> 'event' ->> 'seatsLeft')::int, 1, 'leaving twice is harmless');
reset role;
select pg_temp.as_user(:d);
select throws_ok($$ select public.get_dining_event('gate-2-lunch-d1') $$, 'QA471', null, 'another campus''s meal is invisible');
select throws_ok($$ select public.list_dining_events('gate-2') $$, 'QA404', null, 'another campus''s hub is refused');
reset role;
update public.feature_flags set status = 'off' where campus_id = 'quad-demo-campus' and key = 'social_discovery';
select pg_temp.as_user(:a);
select throws_ok($$ select public.list_circles('gate-2') $$, 'QA470', null, 'discovery stops when the campus flag is off');
select lives_ok($$ select public.list_blocks() $$, 'safety controls still work with discovery off');
reset role;
update public.feature_flags set status = 'on' where campus_id = 'quad-demo-campus' and key = 'social_discovery';

-- Reports and moderation.
select pg_temp.as_user(:a);
insert into ids select 'rep1', public.create_report('event', 'chai-circle-d1', 'unsafe', 'Felt crowded and unsafe', gen_random_uuid()) ->> 'id';
select throws_ok($$ select public.list_reports(null, 1) $$, 'QA403', null, 'students cannot read reports');
reset role;
select pg_temp.as_user(:admin2);
select throws_ok($$ select public.get_report((select id::uuid from ids where name = 'rep1')) $$, 'QA477', null,
  'another campus''s moderator cannot see the report');
reset role;
select pg_temp.as_user(:mod);
select is((public.list_reports('open', 1) ->> 'total')::int, 1, 'the campus moderator sees the report');
select ok((public.get_report((select id::uuid from ids where name = 'rep1')))::text !~ 'a0000000', 'the reporter is not identified');
select is(
  public.update_report((select id::uuid from ids where name = 'rep1'), 'resolved', 'Spoke to the organisers',
    quad_test.version_of('social_reports', ((select id::uuid from ids where name = 'rep1'))::text), gen_random_uuid()) ->> 'status',
  'resolved', 'a moderator resolves the report');
select is(jsonb_array_length(public.get_report((select id::uuid from ids where name = 'rep1')) -> 'audit'), 3,
  'creation, status and note changes are audited');
select lives_ok($$ select public.moderation_action((select id::uuid from ids where name = 'rep1'), 'hide_event', 'Hidden while reviewed', gen_random_uuid()) $$,
  'a moderator hides the reported meal');
reset role;
select is((select hidden from public.dining_events where id = 'chai-circle-d1'), true, 'the meal is hidden');

-- ================================================================ staff pickup and vendor
-- A placed pool order for two students at Gate 2, arrived 1 minute ago.
insert into public.pools (id, restaurant_id, hub_id, status, capacity, participants, closes_at)
  values ('00000000-0000-4000-8000-00000000aa01', 'midnight-biryani', 'gate-2', 'LOCKED', 4, 2, now() - interval '20 minutes');
insert into public.checkouts (pool_id, restaurant_id, hub_id, status, confirm_deadline)
  values ('00000000-0000-4000-8000-00000000aa01', 'midnight-biryani', 'gate-2', 'CONFIRMED', now());
insert into public.checkout_participants (id, pool_id, user_id, state) values
  ('00000000-0000-4000-8000-00000000bb0a', '00000000-0000-4000-8000-00000000aa01', :a, 'PAID'),
  ('00000000-0000-4000-8000-00000000bb0b', '00000000-0000-4000-8000-00000000aa01', :b, 'PAID');
insert into public.checkout_lines (pool_id, owner_id, item_id, name, quantity, unit_price_paise, unit_packaging_paise, unit_tax_paise)
  select '00000000-0000-4000-8000-00000000aa01', p.id, m.id, m.name, 1, m.price_paise, m.packaging_paise, m.tax_paise
  from (values ('00000000-0000-4000-8000-00000000bb0a'::uuid), ('00000000-0000-4000-8000-00000000bb0b'::uuid)) p (id)
  cross join public.menu_items m where m.id = 'veg-dum-biryani';
insert into public.orders (id, pool_id, quote_version, split_mode, created_at, preparing_at, dispatch_at, arrive_at)
  values ('00000000-0000-4000-8000-00000000cc01', '00000000-0000-4000-8000-00000000aa01', 1, 'ITEMIZED',
          now() - interval '10 minutes', now() + interval '1 minute', now() + interval '2 minutes', now() + interval '3 minutes');
insert into public.order_bags (order_id, participant_id, user_id, bag_tag, total_paise, payment_reference) values
  ('00000000-0000-4000-8000-00000000cc01', '00000000-0000-4000-8000-00000000bb0a', :a, 'Q-11', 20000, 'SIM-A'),
  ('00000000-0000-4000-8000-00000000cc01', '00000000-0000-4000-8000-00000000bb0b', :b, 'Q-12', 20000, 'SIM-B');

-- Vendor: own restaurant only, no codes or payments.
select pg_temp.as_user(:vendor);
select ok(public.vendor_orders(null)::text ~ '00000000-0000-4000-8000-00000000cc01', 'the vendor sees the batch');
select ok(public.vendor_orders(null)::text !~ '(SIM-|a0000000|b0000000|pickup)', 'batches carry no payments, identities or codes');
select throws_ok($$ select public.vendor_orders('campus-dosa-co') $$, 'QA403', null, 'another restaurant''s orders are refused');
select throws_ok($$ select public.vendor_set_batch_status('00000000-0000-4000-8000-00000000cc01', 'new', 1, gen_random_uuid()) $$,
  'QA486', null, 'batches only move forward');
select is((public.vendor_mark_unavailable('00000000-0000-4000-8000-00000000cc01', 'veg-dum-biryani', 1, gen_random_uuid())
  ->> 'studentsToReconfirm')::int, 2, 'removing an item affects both students');
reset role;
select ok(
  (select bool_and(a.refund_paise > 0 and a.refund_paise <= b.total_paise)
   from public.order_adjustments a join public.order_bags b on b.participant_id = a.participant_id
   where a.order_id = '00000000-0000-4000-8000-00000000cc01'),
  'refunds are positive and never exceed what was paid');
select is((select sum(total_paise)::int from public.order_bags where order_id = '00000000-0000-4000-8000-00000000cc01'), 40000,
  'paid amounts never increase');
select pg_temp.as_user(:vendor);
select is(public.vendor_set_batch_status('00000000-0000-4000-8000-00000000cc01', 'ready_for_dispatch', 2, gen_random_uuid()) ->> 'status',
  'ready_for_dispatch', 'the vendor marks the batch ready');
reset role;
select ok((select dispatch_at <= now() and arrive_at > now() and preparing_at <= dispatch_at
           from public.orders where id = '00000000-0000-4000-8000-00000000cc01'),
  'dispatching early keeps the timeline consistent');
update public.orders set dispatch_at = now() - interval '2 minutes', arrive_at = now() - interval '1 minute',
  preparing_at = now() - interval '3 minutes' where id = '00000000-0000-4000-8000-00000000cc01';

-- Staff verification.
select pg_temp.as_user(:a);
insert into ids select 'code_a', public.get_order('00000000-0000-4000-8000-00000000cc01') -> 'order' ->> 'pickupCode';
select is(jsonb_array_length(public.get_order('00000000-0000-4000-8000-00000000cc01') -> 'order' -> 'adjustments'), 1,
  'the student sees the removed item and refund');
reset role;
select pg_temp.as_user(:staff2);
select throws_ok($$ select public.staff_verify('00000000-0000-4000-8000-00000000bb0a', '000000', gen_random_uuid()) $$,
  'QA480', null, 'staff at another hub cannot see the bag');
reset role;
select pg_temp.as_user(:staff);
select ok(public.staff_bags('gate-2')::text !~ (select id from ids where name = 'code_a'), 'the staff queue never contains codes');
select is(public.staff_verify('00000000-0000-4000-8000-00000000bb0a', 'x', gen_random_uuid()) ->> 'code', 'wrong_code', 'a wrong code is counted');
select throws_ok($$ select public.staff_collect('00000000-0000-4000-8000-00000000bb0a', gen_random_uuid()) $$, 'QA481', null,
  'collection needs a verified code');
select public.staff_verify('00000000-0000-4000-8000-00000000bb0a', '!', gen_random_uuid());
select is(public.staff_verify('00000000-0000-4000-8000-00000000bb0a', '?', gen_random_uuid()) ->> 'code', 'locked', 'three wrong codes lock the bag');
select is(public.staff_verify('00000000-0000-4000-8000-00000000bb0a', (select id from ids where name = 'code_a'), gen_random_uuid()) ->> 'code',
  'locked', 'even the right code is refused while locked');
select is(public.staff_recover('00000000-0000-4000-8000-00000000bb0a', 'Checked student ID in person', gen_random_uuid()) ->> 'status',
  'ready', 'staff recovery unlocks the bag');
select is(public.staff_verify('00000000-0000-4000-8000-00000000bb0a', (select id from ids where name = 'code_a'), gen_random_uuid()) ->> 'code',
  'wrong_code', 'recovery retires the old code');
reset role;
select pg_temp.as_user(:a);
insert into ids select 'code_a2', public.get_order('00000000-0000-4000-8000-00000000cc01') -> 'order' ->> 'pickupCode';
reset role;
select isnt((select id from ids where name = 'code_a2'), (select id from ids where name = 'code_a'), 'the student sees a new code');
select pg_temp.as_user(:staff);
select is(public.staff_verify('00000000-0000-4000-8000-00000000bb0a', (select id from ids where name = 'code_a2'), gen_random_uuid()) ->> 'ok',
  'true', 'the new code verifies');
select is(public.staff_collect('00000000-0000-4000-8000-00000000bb0a', gen_random_uuid()) ->> 'status', 'collected', 'staff hand over the bag');
select throws_ok($$ select public.staff_collect('00000000-0000-4000-8000-00000000bb0a', gen_random_uuid()) $$, 'QA482', null,
  'a bag cannot be collected twice');
reset role;
select is((select count(*)::int from quad_private.audit_log where entity = 'bag' and entity_id = '00000000-0000-4000-8000-00000000bb0a'),
  7, 'every staff action is audited');
select ok((select bool_and(coalesce(after::text, '') !~ '[0-9]{6}') from quad_private.audit_log where entity = 'bag'),
  'audit history holds no codes');

-- ================================================================ administration
select pg_temp.as_user(:admin2);
select throws_ok($$ select public.admin_update('hubs', 'gate-2', '{"status": "paused"}', 1, gen_random_uuid()) $$, 'QA450', null,
  'an admin cannot change another campus''s hub');
reset role;
select pg_temp.as_user(:admin);
select is((public.admin_list('hubs', null, null, null, null, 1, 20) ->> 'total')::int, 2, 'admins list only their campus''s hubs');
select throws_ok($$ select public.admin_update('hubs', 'gate-2', '{"campusId": "quad-north-campus"}',
  quad_test.version_of('campus_hubs', ('gate-2')::text), gen_random_uuid()) $$, 'QA400', null, 'non-editable fields are rejected');
select is(public.admin_update('flags', 'quad-demo-campus:staff_pickup', '{"status": "on"}',
  quad_test.version_of('feature_flags', 'quad-demo-campus:staff_pickup'), gen_random_uuid()) ->> 'status',
  'on', 'an admin turns on staff pickup');
select throws_ok($$ select public.admin_create_fee_rule(null, 'Bad', '[1000, 2000, 0, 0]', now(), gen_random_uuid()) $$, 'QA400', null,
  'fee schedules that increase are rejected');
select ok((public.admin_audit(null, 1, 20) ->> 'total')::int > 0, 'changes appear in audit history');
reset role;
select pg_temp.as_user(:b);
select throws_ok($$ select public.order_collect('00000000-0000-4000-8000-00000000cc01', '000000', gen_random_uuid()) $$, 'QA403', null,
  'with staff pickup on, students cannot self-collect');
reset role;
select pg_temp.as_user(:amb);
select throws_ok($$ select public.admin_list('flags', null, null, null, null, 1, 20) $$, 'QA403', null, 'ambassadors cannot manage configuration');
select ok(public.ambassador_feedback('gate-2', 'signage', 4, 'Sign is hard to see at night', gen_random_uuid()) ? 'id', 'ambassadors send hub feedback');
select is(public.ambassador_escalate('gate-2', 'high', 'Hub shelf broken', gen_random_uuid()) ->> 'source', 'ambassador', 'ambassadors escalate incidents');
select throws_ok($$ select public.ambassador_feedback('north-gate', 'wait', 3, '', gen_random_uuid()) $$, 'QA404', null,
  'ambassadors act only on their campus');
reset role;

-- ================================================================ reliability
select pg_temp.as_user(:a);
select is((public.take_rate_limit('test_scope', null, 2, 60) ->> 'allowed')::boolean, true, 'first call allowed');
select is((public.take_rate_limit('test_scope', 'ignored', 2, 60) ->> 'allowed')::boolean, true, 'signed-in callers are keyed by account');
select is((public.take_rate_limit('test_scope', null, 2, 60) ->> 'allowed')::boolean, false, 'the limit applies across calls');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select throws_ok($$ select public.take_rate_limit('test_scope', '203.0.113.9', 2, 60) $$, 'QA400', null,
  'signed-out callers must use a server-side HMAC key');
reset role;

insert into public.pools (id, restaurant_id, hub_id, status, capacity, participants, closes_at)
  values ('00000000-0000-4000-8000-00000000aa02', 'campus-dosa-co', 'gate-2', 'OPEN', 4, 0, now() - interval '5 minutes');
select ok((public.run_maintenance() ->> 'settledPools')::int >= 1, 'maintenance settles overdue pools');
select is((select status from public.pools where id = '00000000-0000-4000-8000-00000000aa02'), 'EXPIRED', 'the overdue pool expired');
select is((public.run_maintenance() ->> 'settledPools')::int, 0, 'a second run finds nothing to do');

select * from finish();
rollback;
