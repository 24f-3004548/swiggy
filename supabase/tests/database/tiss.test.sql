-- TISS Mumbai campus model: institution, campuses, hubs, locations, campus
-- scoping, demo pools, campus fee rules and the vendor delay contract.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\set tiss '''70000000-0000-4000-8000-000000000071'''
\set tissnew '''70000000-0000-4000-8000-000000000072'''
\set tadmin '''70000000-0000-4000-8000-0000000000ad'''
\set tstaffmain '''70000000-0000-4000-8000-0000000000c1'''
\set qadmin '''ad000000-0000-4000-8000-0000000000ad'''
\set vendor '''e1000000-0000-4000-8000-0000000000e1'''

create function pg_temp.as_user(p_user text)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;
create temporary table ids (name text primary key, id text) on commit drop;
grant all on ids to authenticated;

-- ================================================================ model
select is((select count(*)::int from public.campuses where institution_id = 'tiss-mumbai'), 2, 'TISS has two campuses');
select is((select count(*)::int from public.campus_hubs where campus_id in ('tiss-main', 'tiss-new')), 11, 'eleven pickup hubs');
select is((select count(*)::int from public.campus_hubs where campus_id = 'tiss-main'), 7, 'seven on the Main Campus');
select is(
  (select array_agg(id::text order by id) from public.campus_hubs where name = 'Main Gate'),
  '{tiss-main-gate,tiss-new-gate}'::text[], 'two hubs share the name Main Gate with distinct ids');
select ok((select bool_and(proposed and latitude is null) from public.campus_hubs where campus_id like 'tiss-%'),
  'TISS hubs are proposed and carry no coordinates');
select is((select location_verification from public.campuses where id = 'tiss-main'), 'verified', 'Main Campus reference is verified');
select is((select location_verification from public.campuses where id = 'tiss-new'), 'single_source', 'New Campus reference is single-source');
select is((select official_name from public.campuses where id = 'tiss-new'), 'Malti and Jal A.D. Naoroji Campus Annexe', 'official name kept');
select throws_ok($$ update public.campuses set location_sources = '[]' where id = 'tiss-main' $$, '23514', null,
  'campus coordinates need a recorded source');
select throws_ok($$ update public.campus_hubs set latitude = 19.04, longitude = 72.91 where id = 'tiss-main-gate' $$, '23514', null,
  'a proposed hub cannot be given coordinates');
select is((select count(*)::int from public.restaurant_hubs where hub_id = 'tiss-main-gate'), 8, 'all simulated restaurants serve Main Campus · Main Gate');
select is((select count(*)::int from public.restaurant_hubs where hub_id = 'gate-2'), 8, 'the Quad Demo Campus is unchanged');

-- ================================================================ pools stay per hub
select pg_temp.as_user(:tiss);
select ok(
  (select bool_and(p ->> 'hubId' = 'tiss-main-gate') from jsonb_array_elements(public.list_pools('tiss-main-gate') -> 'pools') p),
  'Main Campus · Main Gate lists only its own pools');
select ok(
  (select bool_and((p ->> 'simulated')::boolean and not (p ->> 'canJoin')::boolean)
   from jsonb_array_elements(public.list_pools('tiss-main-gate') -> 'pools') p),
  'demo pools are labelled and not joinable');
select throws_ok($$ select public.join_pool(
    (select id from public.pools where hub_id = 'tiss-main-gate' and simulated limit 1), 1, gen_random_uuid()) $$,
  'QA431', null, 'joining a demo pool is refused');
reset role;
update public.pools set closes_at = now() - interval '1 minute' where hub_id = 'tiss-new-hostel-5' and simulated;
select quad_private.settle_pool(id) from public.pools where hub_id = 'tiss-new-hostel-5' and simulated;
select is((select status from public.pools where hub_id = 'tiss-new-hostel-5' and simulated order by created_at limit 1), 'EXPIRED',
  'a demo pool expires instead of locking');
select is((select count(*)::int from public.checkouts c join public.pools p on p.id = c.pool_id where p.simulated), 0,
  'demo pools never open a checkout');
select is(quad_private.refresh_demo_pools(), 1, 'maintenance tops up the missing demo pool');
select is(quad_private.refresh_demo_pools(), 0, 'and does nothing when all six are open');

-- ================================================================ campus scope
select pg_temp.as_user(:tstaffmain);
select lives_ok($$ select public.staff_bags('tiss-main-gate') $$, 'Main Gate staff open their queue');
select throws_ok($$ select public.staff_bags('tiss-new-gate') $$, 'QA403', null,
  'Main Campus staff cannot open New Campus pickup operations');
reset role;
select pg_temp.as_user(:tadmin);
select is((public.admin_list('hubs', null, null, null, null, 1, 50) ->> 'total')::int, 11, 'the TISS admin manages both campuses');
reset role;
select pg_temp.as_user(:qadmin);
select throws_ok($$ select public.admin_update('hubs', 'tiss-main-gate', '{"status": "paused"}', 1, gen_random_uuid()) $$,
  'QA450', null, 'another institution''s admin cannot change TISS hubs');
reset role;

-- ================================================================ restaurant service areas
select is((select count(*)::int from public.restaurant_campuses where campus_id in ('tiss-main', 'tiss-new')), 16,
  'each simulated restaurant has a service area on each TISS campus');
select is((select count(*)::int from public.service_windows w join public.campus_hubs h on h.id = w.hub_id where w.campus_id <> h.campus_id),
  0, 'no window belongs to another campus');
select pg_temp.as_user(:tadmin);
select is((public.admin_list('restaurants', null, null, null, null, 1, 50) ->> 'total')::int, 16,
  'the TISS admin manages only TISS service areas');
select is(public.admin_update('restaurants', 'tiss-new:campus-dosa-co', '{"status": "paused"}', 1, gen_random_uuid()) ->> 'status',
  'paused', 'a campus admin pauses a restaurant on their campus only');
select throws_ok($$ select public.vendor_set_availability('masala-dosa', false, 1, gen_random_uuid()) $$, 'QA421', null,
  'a campus admin cannot change a shared menu');
reset role;
select is((select status from public.restaurant_campuses where restaurant_id = 'campus-dosa-co' and campus_id = 'tiss-main'), 'live',
  'the other campus is unaffected');
select pg_temp.as_user(:tissnew);
select throws_ok($$ select public.list_slots('tiss-new-gate', 'campus-dosa-co', (now() at time zone 'Asia/Kolkata')::date) $$,
  'QA454', null, 'a paused service area takes no scheduled orders');
reset role;
select pg_temp.as_user(:tiss);
select lives_ok($$ select public.list_slots('tiss-main-gate', 'campus-dosa-co', (now() at time zone 'Asia/Kolkata')::date) $$,
  'the same restaurant still serves Main Campus');
reset role;
select ok((select count(*) > 0 and bool_and(w.campus_id = 'tiss-main') from public.service_windows w where w.hub_id = 'tiss-main-gate'),
  'generated windows carry the hub''s campus, not the restaurant''s home campus');
select pg_temp.as_user(:qadmin);
select throws_ok($$ select public.admin_update('restaurants', 'tiss-main:midnight-biryani', '{"status": "paused"}', 1, gen_random_uuid()) $$,
  'QA450', null, 'the restaurant''s home-campus admin cannot manage TISS service areas');
reset role;
update public.restaurant_campuses set status = 'live' where restaurant_id = 'campus-dosa-co';

-- ================================================================ campus fee rules
select is(quad_private.hub_fee_schedule('tiss-new-gate'), '{4000,2000,1000,0}'::integer[], 'no override: the illustrative default');
-- A reservation quoted under the default keeps its amount.
insert into public.service_windows (id, campus_id, restaurant_id, hub_id, starts_at, ends_at, prep_capacity, rider_capacity)
values ('00000000-0000-4000-8000-0000000000d1', 'quad-demo-campus', 'campus-dosa-co', 'tiss-new-gate',
        now() + interval '3 hours', now() + interval '3 hours 15 minutes', 5, 5),
       ('00000000-0000-4000-8000-0000000000d2', 'quad-demo-campus', 'campus-dosa-co', 'tiss-new-gate',
        now() + interval '4 hours', now() + interval '4 hours 15 minutes', 5, 5);
select pg_temp.as_user(:tissnew);
insert into ids select 'r_before', public.reserve_window('00000000-0000-4000-8000-0000000000d1', 'tiss-new-gate', 'campus-dosa-co',
  '[{"itemId": "masala-dosa", "quantity": 1}]', gen_random_uuid()) -> 'reservation' ->> 'id';
reset role;
select pg_temp.as_user(:tadmin);
insert into ids select 'rule', public.admin_create_fee_rule('tiss-new', 'New Campus pilot', '[3000, 1500, 500, 0]',
  now() - interval '1 minute', gen_random_uuid()) ->> 'id';
select is(public.admin_update('fee-rules', (select id from ids where name = 'rule'), '{"status": "active"}', 1, gen_random_uuid()) ->> 'status',
  'active', 'the TISS admin activates a New Campus rule');
reset role;
select is(quad_private.hub_fee_schedule('tiss-new-gate'), '{3000,1500,500,0}'::integer[], 'New Campus hubs use the active rule');
select is(quad_private.hub_fee_schedule('tiss-main-gate'), '{4000,2000,1000,0}'::integer[], 'Main Campus keeps the default');
select is((select delivery_paise::int from public.scheduled_reservations where id = (select id::uuid from ids where name = 'r_before')), 4000,
  'an existing quote is a snapshot and never changes');
select pg_temp.as_user(:tissnew);
select is((public.reserve_window('00000000-0000-4000-8000-0000000000d2', 'tiss-new-gate', 'campus-dosa-co',
  '[{"itemId": "masala-dosa", "quantity": 1}]', gen_random_uuid()) -> 'reservation' -> 'totals' ->> 'deliveryFeePaise')::int, 3000,
  'new quotes use the active rule');
select is((public.fee_schedule('tiss-new-gate') -> 'schedulePaise'), '[3000, 1500, 500, 0]'::jsonb, 'the app reads the same schedule');
reset role;
-- Effective-time boundary: a rule activated for the future does not apply yet.
select pg_temp.as_user(:tadmin);
insert into ids select 'future_rule', public.admin_create_fee_rule('tiss-main', 'Main Campus next term', '[2000, 1000, 0, 0]',
  now() + interval '1 hour', gen_random_uuid()) ->> 'id';
select public.admin_update('fee-rules', (select id from ids where name = 'future_rule'), '{"status": "active"}', 1, gen_random_uuid());
reset role;
select is(quad_private.hub_fee_schedule('tiss-main-gate'), '{4000,2000,1000,0}'::integer[],
  'an active rule with a future effective time does not apply yet');
select is(quad_private.hub_fee_schedule('tiss-new-gate'), '{3000,1500,500,0}'::integer[],
  'scheduling a rule on one campus leaves the other campus''s current rule in force');
update public.fee_rules set effective_from = now() where id = (select id::uuid from ids where name = 'future_rule');
select is(quad_private.hub_fee_schedule('tiss-main-gate'), '{2000,1000,0,0}'::integer[], 'it applies from its effective time');
select throws_ok($$ insert into public.fee_rules (campus_id, name, status, schedule_paise, effective_from)
    select 'tiss-main', 'Duplicate', 'active', '{1000,500,0,0}', effective_from from public.fee_rules where id = (select id::uuid from ids where name = 'future_rule') $$,
  '23505', null, 'two active rules cannot share an effective time');
select ok((select count(*) >= 2 from quad_private.audit_log where entity = 'fee-rules' and campus_id = 'tiss-main'),
  'fee rule creation and activation are audited');

select ok(position('hub_delivery_fee(v_checkout.hub_id, v_n)' in pg_get_functiondef('quad_private.compute_quote(uuid)'::regprocedure)) > 0,
  'pooled checkout quotes use the hub''s campus rule');

-- ================================================================ vendor delay contract
select pg_temp.as_user(:vendor);
select ok(
  (select bool_and(w ? 'capacityRowId' and w ? 'version' and w ? 'delayMinutes')
   from jsonb_array_elements(public.vendor_demand(null) -> 'windows') w),
  'demand windows carry the capacity row and version for delay reports');
reset role;

-- ================================================================ presets
select pg_temp.as_user(:tiss);
select is(public.create_routine('Dinner', 'dinner', '[1,2,3]', '20:00', 'desi-thali-house', 'tiss-main-hostel-1', null, gen_random_uuid()) ->> 'preset',
  'dinner', 'a dinner routine can be created');
reset role;

select * from finish();
rollback;
