-- Run with `supabase test db` on the seeded local stack.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

\set a '''a0000000-0000-4000-8000-00000000000a'''
\set b '''b0000000-0000-4000-8000-00000000000b'''

-- The API smoke test also uses these students. Isolate their initial state
-- within this transaction so the final rollback restores their saved data.
delete from public.pools p using public.pool_members m where m.pool_id = p.id and m.user_id in (:a, :b);
delete from public.carts where user_id in (:a, :b);
delete from public.user_preferences where user_id in (:a, :b);

-- ---------------------------------------------------------------- seed shape
select is((select count(*)::int from public.restaurant_hubs where hub_id = 'hostel-b'), 0,
  'Hostel B has no restaurants');
select is(
  (select row(price_paise, packaging_paise, tax_paise, available)::text
     from public.menu_items where id = 'spicy-paneer-rice-bowl'),
  row(12900, 500, 600, true)::text,
  'Gate 2 paneer bowl keeps its paise');
select ok(exists (select 1 from public.menu_items where not available), 'an unavailable item exists');
select ok(
  (select count(*) from pg_tables where schemaname = 'public'
     and tablename in ('campuses','campus_hubs','restaurants','restaurant_hubs','menu_items',
                       'user_preferences','carts','cart_items')
     and rowsecurity) = 8,
  'RLS is enabled on every round 2 table');

-- ---------------------------------------------------------------- anon
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.menu_items $$, '42501', null, 'anon cannot read the catalog table');
select throws_ok($$ select * from public.carts $$, '42501', null, 'anon cannot read carts');
select throws_ok($$ select * from public.user_preferences $$, '42501', null, 'anon cannot read preferences');
select throws_ok(
  $$ select public.replace_cart('gate-2', 0, '[]'::jsonb) $$, '42501', null,
  'anon cannot call replace_cart');
reset role;

-- ---------------------------------------------------------------- student A writes
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select ok((select count(*) from public.menu_items) > 0, 'signed-in student reads the catalog');

select is(
  public.replace_cart('gate-2', 0, '[{"itemId":"spicy-paneer-rice-bowl","quantity":2}]'::jsonb),
  '{"version": 1, "restaurantId": "midnight-biryani"}'::jsonb,
  'first save creates the cart at version 1');

select throws_ok(
  $$ select public.replace_cart('gate-2', 0, '[{"itemId":"veg-dum-biryani","quantity":1}]'::jsonb) $$,
  'QA409', null, 'stale version is rejected');
select is((select version from public.carts where hub_id = 'gate-2'), 1, 'stale write left version unchanged');
select is((select quantity from public.cart_items), 2, 'stale write left lines unchanged');

select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"spicy-paneer-rice-bowl","quantity":1},{"itemId":"masala-dosa","quantity":1}]'::jsonb) $$,
  'QA424', null, 'mixed restaurants are rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"mutton-biryani","quantity":1}]'::jsonb) $$,
  'QA422', null, 'unavailable items are rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"no-such-item","quantity":1}]'::jsonb) $$,
  'QA421', null, 'unknown items are rejected');
select throws_ok(
  $$ select public.replace_cart('hostel-b', 0, '[{"itemId":"masala-dosa","quantity":1}]'::jsonb) $$,
  'QA423', null, 'items from restaurants that do not serve the hub are rejected');
select throws_ok(
  $$ select public.replace_cart('gate-9', 0, '[]'::jsonb) $$,
  'QA404', null, 'unknown hubs are rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"masala-dosa","quantity":0}]'::jsonb) $$,
  'QA400', null, 'zero quantity is rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"masala-dosa","quantity":1.5}]'::jsonb) $$,
  'QA400', null, 'fractional quantity is rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"masala-dosa","quantity":"1"}]'::jsonb) $$,
  'QA400', null, 'string quantity is rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"masala-dosa","quantity":1,"pricePaise":1}]'::jsonb) $$,
  'QA400', null, 'client-submitted prices are rejected');
select throws_ok(
  $$ select public.replace_cart('gate-2', 1, '[{"itemId":"masala-dosa","quantity":1},{"itemId":"masala-dosa","quantity":1}]'::jsonb) $$,
  'QA400', null, 'duplicate lines are rejected');

-- Direct writes bypassing replace_cart are not granted.
select throws_ok(
  $$ update public.cart_items set quantity = 20 $$, '42501', null, 'no direct cart_items update');
select throws_ok(
  $$ insert into public.carts (user_id, hub_id) values (auth.uid(), 'hostel-b') $$, '42501', null,
  'no direct cart insert');
select throws_ok(
  $$ update public.menu_items set price_paise = 1 $$, '42501', null, 'students cannot change prices');

select is(
  public.replace_cart('gate-2', 1, '[]'::jsonb),
  '{"version": 2, "restaurantId": null}'::jsonb,
  'emptying the cart clears its restaurant');
select is(
  public.replace_cart('gate-2', 2, '[{"itemId":"masala-dosa","quantity":3}]'::jsonb) ->> 'restaurantId',
  'campus-dosa-co', 'replacing with another restaurant works after emptying');

insert into public.user_preferences (user_id, campus_id, hub_id, dietary, budget_paise)
  values (auth.uid(), 'quad-demo-campus', 'gate-2', 'vegan', 15000);
select throws_ok(
  $$ insert into public.user_preferences (user_id, campus_id, hub_id)
       values ('b0000000-0000-4000-8000-00000000000b', 'quad-demo-campus', 'gate-2') $$,
  '42501', null, 'cannot write preferences for another student');
select throws_ok(
  $$ update public.user_preferences set hub_id = 'gate-9' $$,
  '23503', null, 'preferences must reference a real campus hub');
reset role;

-- ---------------------------------------------------------------- student B isolation
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.carts), 0, 'B sees none of A''s carts');
select is((select count(*)::int from public.cart_items), 0, 'B sees none of A''s cart lines');
select is((select count(*)::int from public.user_preferences), 0, 'B sees none of A''s preferences');

update public.user_preferences set hub_id = 'hostel-b';
select is((select count(*)::int from public.user_preferences), 0, 'B update touched nothing');

select is(
  public.replace_cart('gate-2', 0, '[{"itemId":"egg-kathi-roll","quantity":1}]'::jsonb),
  '{"version": 1, "restaurantId": "night-owl-rolls"}'::jsonb,
  'B gets a separate cart for the same hub');
reset role;

select is(
  (select array_agg(c.restaurant_id order by c.user_id)::text from public.carts c
    where c.hub_id = 'gate-2' and c.user_id in (:a, :b)),
  '{campus-dosa-co,night-owl-rolls}',
  'A and B carts stayed separate');
select is(
  (select hub_id from public.user_preferences where user_id = :a), 'gate-2',
  'A preferences unchanged by B');

select * from finish();
rollback;
