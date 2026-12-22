-- Round 4 AutoSplit checkout, simulated payment, orders and pickup.
-- Run with `supabase test db` on the seeded local stack. Everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(65);

\set a '''a0000000-0000-4000-8000-00000000000a'''
\set b '''b0000000-0000-4000-8000-00000000000b'''
\set c '''c0000000-0000-4000-8000-00000000000c'''

delete from public.pools p using public.pool_members m
  where m.pool_id = p.id and m.user_id in (:a, :b, :c);
delete from public.carts where user_id in (:a, :b, :c);
insert into auth.users (instance_id, id, aud, role, email)
  values ('00000000-0000-0000-0000-000000000000', :c, 'authenticated', 'authenticated', 'student.c@quad.test')
  on conflict (id) do nothing;

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;

-- ---------------------------------------------------------------- structure
select ok(
  (select count(*) from pg_tables where schemaname = 'public' and rowsecurity
     and tablename in ('restaurant_offers', 'checkouts', 'checkout_participants', 'checkout_lines',
       'checkout_portions', 'checkout_quotes', 'checkout_shares', 'checkout_payments',
       'checkout_requests', 'orders', 'order_bags')) = 11,
  'RLS is enabled on every round 4 table');
select ok(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'checkouts')
  and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
    and tablename in ('checkout_lines', 'checkout_shares', 'checkout_payments', 'order_bags', 'orders')),
  'only checkout status rows are published for Realtime');
select is(
  (select count(*)::int from information_schema.columns
     where table_schema = 'public' and table_name = 'checkouts' and column_name in ('user_id', 'email')),
  0, 'checkout rows carry no student identity');

select is(
  (select array_agg(share order by id)::text from quad_private.allocate(10,
     array['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b',
           '00000000-0000-4000-8000-00000000000c']::uuid[], array[1, 1, 1]::bigint[])),
  '{4,3,3}', 'leftover paise go out by largest remainder, ties to the lowest ID');
select is(
  (select array_agg(share || ':' || bumped order by id)::text from quad_private.allocate(10001,
     array['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b']::uuid[],
     array[2, 1]::bigint[])),
  '{6667:false,3334:true}', 'the larger remainder wins the leftover paisa');

-- ---------------------------------------------------------------- pool locks, checkout opens
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select public.replace_cart('gate-2', 0, '[{"itemId":"spicy-paneer-rice-bowl","quantity":2}]');
insert into ids select 'pool', (public.create_pool('midnight-biryani', 'gate-2', 3, 10, gen_random_uuid()) #>> '{pool,id}')::uuid;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select public.replace_cart('gate-2', 0,
  '[{"itemId":"veg-dum-biryani","quantity":1},{"itemId":"chicken-dum-biryani","quantity":1}]');
select public.join_pool((select id from ids where name = 'pool'), 1, gen_random_uuid());
reset role;

update public.pools set closes_at = now() - interval '1 second' where id = (select id from ids where name = 'pool');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.get_pool((select id from ids where name = 'pool')) #>> '{pool,checkoutStatus}',
  'AWAITING_CONFIRMATION', 'locking a pool opens its checkout');
-- A edits the cart after lock; the snapshot must not change.
select public.replace_cart('gate-2', 1, '[{"itemId":"veg-dum-biryani","quantity":5}]');
select is(
  public.get_checkout((select id from ids where name = 'pool')) -> 'checkout'
    #- '{poolId}' #- '{confirmDeadline}' #- '{myShare}' #- '{discount}',
  '{"hubId": "gate-2", "restaurantId": "midnight-biryani", "status": "AWAITING_CONFIRMATION",
    "version": 1, "quoteVersion": 1, "splitMode": "ITEMIZED", "equalAgreed": 0, "myEqualVote": false,
    "participants": 2, "confirmed": 0, "paid": 0, "orderTotalPaise": 63400, "sharedDishes": [],
    "myState": "PENDING", "previousShare": null, "changeReason": null, "orderId": null}'::jsonb,
  'checkout summary is aggregate-only');
select is(
  public.get_checkout((select id from ids where name = 'pool')) #> '{checkout,myShare}' #- '{lines}',
  '{"itemsPaise": 25800, "sharedPaise": 0, "discountPaise": 2164, "packagingPaise": 1000,
    "taxPaise": 1200, "deliveryPaise": 2000, "roundingPaise": 0, "totalPaise": 27836}'::jsonb,
  'A''s itemized share uses the snapshot, not the edited cart');
select is(
  public.get_checkout((select id from ids where name = 'pool')) #> '{checkout,discount}',
  '{"label": "Simulated offer: ₹50 off pool orders from ₹400", "orderDiscountPaise": 5000}'::jsonb,
  'the simulated offer applies to the order');
select ok(
  public.get_checkout((select id from ids where name = 'pool'))::text !~ '(veg-dum|chicken-dum|b0000000)',
  'A never sees B''s items or identity');
select throws_ok($$ select * from public.checkout_lines $$, '42501', null, 'no direct reads of lines');
select throws_ok($$ select * from public.checkout_shares $$, '42501', null, 'no direct reads of shares');
select throws_ok($$ select * from public.order_bags $$, '42501', null, 'no direct reads of pickup codes');
select throws_ok($$ update public.checkouts set status = 'CONFIRMED' $$, '42501', null, 'no direct status writes');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  (public.get_checkout((select id from ids where name = 'pool')) #>> '{checkout,myShare,totalPaise}')::int,
  35564, 'B''s share takes the leftover discount paisa by largest remainder');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select public.get_checkout((select id from ids where name = 'pool')) $$, 'QA407', null,
  'non-participants cannot see the checkout');
select is((select count(*)::int from public.checkouts), 0, 'non-participants cannot read the checkout row');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$ select public.get_checkout((select id from ids where name = 'pool')) $$, '42501', null,
  'anon cannot call checkout functions');
reset role;

select is(
  (select sum(total_paise)::int from public.checkout_shares
     where pool_id = (select id from ids where name = 'pool') and quote_version = 1),
  (select total_paise::int from public.checkout_quotes
     where pool_id = (select id from ids where name = 'pool') and quote_version = 1),
  'shares sum exactly to the order total');

-- ---------------------------------------------------------------- equal split needs everyone
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.checkout_vote((select id from ids where name = 'pool'), true, 1, gen_random_uuid())
    #> '{checkout}' #- '{poolId}' #- '{confirmDeadline}' #- '{myShare}' #- '{discount}' #- '{sharedDishes}'
    #- '{hubId}' #- '{restaurantId}' #- '{orderId}' #- '{previousShare}' #- '{changeReason}',
  '{"status": "AWAITING_CONFIRMATION", "version": 2, "quoteVersion": 1, "splitMode": "ITEMIZED",
    "equalAgreed": 1, "myEqualVote": true, "participants": 2, "confirmed": 0, "paid": 0,
    "orderTotalPaise": 63400, "myState": "PENDING"}'::jsonb,
  'one vote does not switch to equal');
select throws_ok(
  $$ select public.checkout_vote((select id from ids where name = 'pool'), true, 1, gen_random_uuid()) $$,
  'QA409', null, 'stale checkout version is rejected');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  public.checkout_vote((select id from ids where name = 'pool'), true, 2, gen_random_uuid())
    #>> '{checkout,splitMode}',
  'EQUAL', 'equal split applies once everyone agrees');
select is(
  (public.get_checkout((select id from ids where name = 'pool')) #> '{checkout}') @>
    '{"quoteVersion": 2, "myShare": {"totalPaise": 31700}}'::jsonb,
  true, 'equal split divides the order total');
reset role;

-- ---------------------------------------------------------------- confirm and re-quote
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select public.checkout_confirm((select id from ids where name = 'pool'), 1, gen_random_uuid()) $$,
  'QA409', null, 'confirming a stale quote is rejected');
insert into ids values ('confirm_a', gen_random_uuid());
select is(
  public.checkout_confirm((select id from ids where name = 'pool'), 2, (select id from ids where name = 'confirm_a'))
    #>> '{checkout,myState}',
  'CONFIRMED', 'A confirms the reviewed quote');
select is(
  public.checkout_confirm((select id from ids where name = 'pool'), 2, (select id from ids where name = 'confirm_a'))
    #>> '{checkout,confirmed}',
  '1', 'retrying a confirmation is safe');
select throws_ok(
  $$ select public.checkout_pay((select id from ids where name = 'pool'), 2, gen_random_uuid()) $$,
  'QA436', null, 'nobody pays before everyone confirms');
reset role;

-- B shares the chicken biryani: amounts change, so A's confirmation resets.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select public.checkout_share((select id from ids where name = 'pool'), 'chicken-dum-biryani', 1,
  (select version from public.checkouts where pool_id = (select id from ids where name = 'pool')), gen_random_uuid());
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.get_checkout((select id from ids where name = 'pool')) #> '{checkout}' #- '{myShare}'
    #- '{poolId}' #- '{confirmDeadline}' #- '{discount}' #- '{hubId}' #- '{restaurantId}' #- '{orderId}'
    #- '{version}' #- '{orderTotalPaise}' #- '{equalAgreed}' #- '{myEqualVote}' #- '{splitMode}'
    #- '{participants}' #- '{paid}',
  '{"status": "AWAITING_CONFIRMATION", "quoteVersion": 3, "confirmed": 0, "myState": "PENDING",
    "previousShare": {"quoteVersion": 2, "totalPaise": 31700}, "changeReason": "Shared dish portions changed.",
    "sharedDishes": [{"itemId": "chicken-dum-biryani", "name": "Chicken Dum Biryani", "quantity": 1,
      "totalPortions": 1, "myPortions": 0, "sharedByMe": false}]}'::jsonb,
  'a re-quote resets A''s confirmation and shows the previous amount');
select public.checkout_share((select id from ids where name = 'pool'), 'chicken-dum-biryani', 1,
  (select version from public.checkouts where pool_id = (select id from ids where name = 'pool')), gen_random_uuid());
select throws_ok(
  $$ select public.checkout_share((select id from ids where name = 'pool'), 'masala-dosa', 1,
       (select version from public.checkouts where pool_id = (select id from ids where name = 'pool')), gen_random_uuid()) $$,
  'QA440', null, 'only dishes in this checkout can be shared');
select is(
  public.checkout_vote((select id from ids where name = 'pool'), false,
    (select version from public.checkouts where pool_id = (select id from ids where name = 'pool')), gen_random_uuid())
    #> '{checkout,myShare}' #- '{lines}',
  '{"itemsPaise": 25800, "sharedPaise": 9450, "discountPaise": 2957, "packagingPaise": 1250,
    "taxPaise": 1650, "deliveryPaise": 2000, "roundingPaise": 0, "totalPaise": 37193}'::jsonb,
  'itemized again: A pays own items, half the shared dish and a proportional discount');
select is(
  public.get_checkout((select id from ids where name = 'pool')) #> '{checkout,myShare,lines}',
  '[{"itemId": "spicy-paneer-rice-bowl", "name": "Spicy Paneer Rice Bowl", "quantity": 2, "kind": "OWN",
     "portions": null, "totalPortions": null, "amountPaise": 25800},
    {"itemId": "chicken-dum-biryani", "name": "Chicken Dum Biryani", "quantity": 1, "kind": "SHARED",
     "portions": 1, "totalPortions": 2, "amountPaise": 9450}]'::jsonb,
  'A sees own lines and claimed portions only');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  (public.get_checkout((select id from ids where name = 'pool')) #>> '{checkout,myShare,totalPaise}')::int,
  26207, 'B''s itemized share with half the shared dish');
reset role;

-- ---------------------------------------------------------------- unavailable item
update public.menu_items set available = false where id = 'veg-dum-biryani';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  public.checkout_confirm((select id from ids where name = 'pool'),
    (select quote_version from public.checkouts where pool_id = (select id from ids where name = 'pool')),
    gen_random_uuid()) ->> 'outcome',
  'requoted', 'an unavailable item is removed and the quote changes instead of confirming');
select is(
  public.get_checkout((select id from ids where name = 'pool')) #> '{checkout}' @>
    '{"myState": "PENDING", "changeReason": "An item became unavailable and was removed."}'::jsonb,
  true, 'the change is explained and needs a fresh confirmation');
reset role;
update public.menu_items set available = true where id = 'veg-dum-biryani';

-- ---------------------------------------------------------------- confirm, pay, place order
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select public.checkout_confirm((select id from ids where name = 'pool'),
  (select quote_version from public.checkouts where pool_id = (select id from ids where name = 'pool')), gen_random_uuid());
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  public.checkout_confirm((select id from ids where name = 'pool'),
    (select quote_version from public.checkouts where pool_id = (select id from ids where name = 'pool')),
    gen_random_uuid()) #>> '{checkout,status}',
  'AWAITING_PAYMENT', 'all confirmations move the checkout to payment');
insert into ids values ('pay_b', gen_random_uuid());
select is(
  public.checkout_pay((select id from ids where name = 'pool'),
    (select quote_version from public.checkouts where pool_id = (select id from ids where name = 'pool')),
    (select id from ids where name = 'pay_b')) #>> '{checkout,myState}',
  'PAID', 'B pays (simulated)');
select is(
  public.checkout_pay((select id from ids where name = 'pool'), 1, (select id from ids where name = 'pay_b'))
    #>> '{checkout,paid}',
  '1', 'retrying a payment never charges twice');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.checkout_pay((select id from ids where name = 'pool'),
    (select quote_version from public.checkouts where pool_id = (select id from ids where name = 'pool')),
    gen_random_uuid()) #>> '{checkout,status}',
  'CONFIRMED', 'the last payment places the order');
insert into ids select 'order', (public.get_checkout((select id from ids where name = 'pool')) #>> '{checkout,orderId}')::uuid;
select throws_ok(
  $$ select public.checkout_withdraw((select id from ids where name = 'pool'),
       (select version from public.checkouts where pool_id = (select id from ids where name = 'pool')), gen_random_uuid()) $$,
  'QA435', null, 'no withdrawal after the order is placed');
reset role;

select is(
  (select count(*)::int from public.orders where pool_id = (select id from ids where name = 'pool')),
  1, 'exactly one order');
select is(
  (select sum(amount_paise)::int from public.checkout_payments
     where pool_id = (select id from ids where name = 'pool') and status = 'SUCCEEDED'),
  (select total_paise::int from public.checkout_quotes q join public.orders o
     on o.pool_id = q.pool_id and o.quote_version = q.quote_version
     where o.pool_id = (select id from ids where name = 'pool')),
  'successful simulated payments equal the order total');
select ok(
  (select bool_and(quad_private.bag_code(b) ~ '^[0-9]{6}$') and count(distinct b.bag_tag) = 2
     from public.order_bags b where b.order_id = (select id from ids where name = 'order')),
  'each bag has a private six-digit code and its own tag');
select is(
  (select count(*)::int from public.cart_items ci join public.carts c on c.id = ci.cart_id
     where c.user_id = :b and c.hub_id = 'gate-2'),
  0, 'B''s unchanged cart is cleared after ordering');
select is(
  (select jsonb_agg(ci.item_id) from public.cart_items ci join public.carts c on c.id = ci.cart_id
     where c.user_id = :a and c.hub_id = 'gate-2'),
  '["veg-dum-biryani"]'::jsonb, 'A''s cart, edited after lock, is preserved');

create temporary table codes on commit drop as
  select case b.user_id when :a then 'a' else 'b' end as who, quad_private.bag_code(b) as code
  from public.order_bags b where b.order_id = (select id from ids where name = 'order');
grant select on codes to authenticated;

-- ---------------------------------------------------------------- orders and pickup
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select public.get_order((select id from ids where name = 'order')) $$, 'QA408', null,
  'other students cannot see the order');
select is(public.list_orders() -> 'orders', '[]'::jsonb, 'other students have no orders listed');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.get_order((select id from ids where name = 'order')) #>> '{order,pickupCode}',
  (select code from codes where who = 'a'),
  'A sees only A''s pickup code');
select ok(
  public.get_order((select id from ids where name = 'order'))::text
    !~ (select code from codes where who = 'b'),
  'B''s code never appears in A''s order');
select is(
  public.get_order((select id from ids where name = 'order')) #>> '{order,status}', 'CONFIRMED',
  'a new order starts CONFIRMED');
select is(
  public.order_pickup((select id from ids where name = 'order'), 'ALTERNATE_HUB', 'hostel-b', gen_random_uuid())
    #>> '{order,alternateHubId}',
  'hostel-b', 'an alternate hub on the same campus can be chosen before dispatch');
select is(
  public.get_order((select id from ids where name = 'order')) -> 'order' ->> 'hubId' || ' / ' ||
  (public.get_order((select id from ids where name = 'order')) #>> '{order,hub,name}'),
  'gate-2 / Hostel B Lobby', 'hubId stays the pool hub while hub shows where this student collects');
select throws_ok(
  $$ select public.order_pickup((select id from ids where name = 'order'), 'ALTERNATE_HUB', 'gate-2', gen_random_uuid()) $$,
  'QA404', null, 'the alternate hub must differ from the pool hub');
select throws_ok(
  $$ select public.order_collect((select id from ids where name = 'order'), '000000', gen_random_uuid()) $$,
  'QA439', null, 'bags cannot be collected before they reach the hub');
reset role;

-- Simulated time passes: the order reaches the hub.
update public.orders
  set created_at = now() - interval '10 minutes', preparing_at = now() - interval '9 minutes',
      dispatch_at = now() - interval '7 minutes', arrive_at = now() - interval '4 minutes'
  where id = (select id from ids where name = 'order');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(public.get_order((select id from ids where name = 'order')) #>> '{order,status}', 'AT_HUB',
  'status follows the simulated schedule');
select throws_ok(
  $$ select public.order_pickup((select id from ids where name = 'order'), 'STEP_FREE', null, gen_random_uuid()) $$,
  'QA435', null, 'pickup changes close at dispatch');
select is(
  public.order_collect((select id from ids where name = 'order'), 'abc', gen_random_uuid()) ->> 'outcome',
  'invalid_code', 'a wrong code is rejected');
select is(
  (public.get_order((select id from ids where name = 'order')) #>> '{order,pickupAttemptsRemaining}')::int,
  4, 'the failed attempt is counted');
select is(
  public.order_collect((select id from ids where name = 'order'),
    (select code from codes where who = 'a'),
    gen_random_uuid()) #>> '{order,status}',
  'AT_HUB', 'A collects; the order waits for B');
reset role;

update public.order_bags set failed_attempts = 5
  where order_id = (select id from ids where name = 'order') and user_id = :b;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select throws_ok(
  $$ select public.order_collect((select id from ids where name = 'order'), '123456', gen_random_uuid()) $$,
  'QA438', null, 'five wrong codes lock the bag');
reset role;
update public.order_bags set failed_attempts = 0
  where order_id = (select id from ids where name = 'order') and user_id = :b;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  public.order_collect((select id from ids where name = 'order'),
    (select code from codes where who = 'b'),
    gen_random_uuid()) #> '{order}' @> '{"status": "COMPLETED", "collectedBags": 2}'::jsonb,
  true, 'the last collection completes the order');
reset role;

-- ---------------------------------------------------------------- withdrawal and cancellation
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select public.replace_cart('gate-2', (select version from public.carts where user_id = :a and hub_id = 'gate-2'),
  '[{"itemId":"masala-dosa","quantity":1}]');
insert into ids select 'pool2', (public.create_pool('campus-dosa-co', 'gate-2', 3, 5, gen_random_uuid()) #>> '{pool,id}')::uuid;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select public.join_pool((select id from ids where name = 'pool2'), 1, gen_random_uuid());
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select public.replace_cart('gate-2', coalesce((select version from public.carts where user_id = :c and hub_id = 'gate-2'), 0),
  '[{"itemId":"ghee-podi-idli","quantity":1}]');
select public.join_pool((select id from ids where name = 'pool2'), 2, gen_random_uuid());
reset role;
update public.pools set closes_at = now() - interval '1 second' where id = (select id from ids where name = 'pool2');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  (public.get_checkout((select id from ids where name = 'pool2')) #>> '{checkout,myShare,deliveryPaise}')::int,
  1000, 'three participants pay ₹10 delivery each');
select public.checkout_confirm((select id from ids where name = 'pool2'), 1, gen_random_uuid());
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :c, 'role', 'authenticated')::text, true);
select is(
  public.checkout_withdraw((select id from ids where name = 'pool2'),
    (select version from public.checkouts where pool_id = (select id from ids where name = 'pool2')), gen_random_uuid())
    #> '{checkout}' @> '{"myState": "WITHDRAWN", "myShare": null, "participants": 2}'::jsonb,
  true, 'C withdraws');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :a, 'role', 'authenticated')::text, true);
select is(
  public.get_checkout((select id from ids where name = 'pool2')) #> '{checkout}' @>
    '{"myState": "PENDING", "quoteVersion": 2, "myShare": {"deliveryPaise": 2000},
      "changeReason": "A participant withdrew. Delivery and shares were recalculated."}'::jsonb,
  true, 'the higher delivery fee is never applied silently: A must confirm again');
reset role;

update public.checkouts set confirm_deadline = now() - interval '1 second'
  where pool_id = (select id from ids where name = 'pool2');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :b, 'role', 'authenticated')::text, true);
select is(
  public.get_checkout((select id from ids where name = 'pool2')) #>> '{checkout,status}',
  'CANCELLED', 'an unfinished checkout cancels at its deadline');
select throws_ok(
  $$ select public.checkout_confirm((select id from ids where name = 'pool2'), 2, gen_random_uuid()) $$,
  'QA435', null, 'a cancelled checkout cannot change');
reset role;

select * from finish();
rollback;
