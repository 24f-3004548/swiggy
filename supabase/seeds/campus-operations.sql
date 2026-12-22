-- Campus operations scenario: a second (simulated) campus for isolation
-- tests, simulated Zero-Wait capacity, feature flags, the default fee rule,
-- ambassador onboarding tasks, public venues, DineTogether meals and Food
-- Circles. Runs after supabase/seed.sql on `supabase db reset`.
--
-- Idempotent and repeatable: re-running it refreshes meal times to the next
-- seven campus days without touching sign-ups, so the competition scenario
-- can be rehearsed again (see supabase/README.md). It holds no personal data.

-- ---------------------------------------------------------------- campuses
update public.campuses set city = 'Bengaluru', status = 'active' where id = 'quad-demo-campus' and city = '';

insert into public.campuses (id, name, simulated, city, status) values
  ('quad-north-campus', 'Quad North Campus', true, 'Pune', 'onboarding')
on conflict (id) do nothing;

insert into public.campus_hubs (id, campus_id, name, location, access, sort_order) values
  ('north-gate', 'quad-north-campus', 'North Gate', 'Security cabin at the north gate', 'Step-free, staffed 8 am to midnight', 0)
on conflict (id) do nothing;

insert into public.restaurants (id, campus_id, name, cuisines, simulated, sort_order) values
  ('north-canteen', 'quad-north-campus', 'North Canteen', '{North Indian}', true, 0)
on conflict (id) do nothing;

insert into public.restaurant_campuses (restaurant_id, campus_id) values
  ('north-canteen', 'quad-north-campus')
on conflict do nothing;

insert into public.restaurant_hubs (campus_id, restaurant_id, hub_id) values
  ('quad-north-campus', 'north-canteen', 'north-gate')
on conflict do nothing;

insert into public.menu_items (
  id, restaurant_id, name, description, dietary, spicy, price_paise, packaging_paise, tax_paise,
  available, sort_order, category, filling, high_protein
) values
  ('north-rajma-chawal', 'north-canteen', 'Rajma Chawal', 'Kidney bean curry with steamed rice.', 'vegetarian', false,
   9000, 500, 450, true, 0, 'North Indian', true, true),
  ('north-aloo-paratha', 'north-canteen', 'Aloo Paratha', 'Two stuffed parathas with curd.', 'vegetarian', false,
   7000, 500, 350, true, 1, 'North Indian', true, false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- capacity (simulated)
insert into public.restaurant_capacity (restaurant_id, first_minute, last_minute, slot_minutes, prep_per_slot)
select r.id, 8 * 60, 23 * 60 + 30, 15, case r.id when 'momo-junction' then 4 else 6 end
from public.restaurants r
on conflict (restaurant_id) do nothing;

insert into public.delivery_capacity (hub_id, riders_per_slot)
select h.id, case h.id when 'gate-2' then 5 else 3 end
from public.campus_hubs h
on conflict (hub_id) do nothing;

-- ---------------------------------------------------------------- flags and fee rules
insert into public.feature_flags (campus_id, key, description, status, rollout_percent)
select c.id, f.key, f.description, f.status, 100
from public.campuses c
cross join (values
  ('social_discovery', 'DineTogether and Food Circles discovery.', 'on'),
  ('zero_wait', 'Scheduled pickup windows.', 'on'),
  ('routines', 'Recurring meal routines and reminders.', 'on'),
  ('food_guide_live', 'Live provider calls in Food Guide.', 'on'),
  ('staff_pickup', 'Require hub staff to verify pickup codes (disables the student demo handoff).', 'off')
) as f (key, description, status)
on conflict (campus_id, key) do nothing;

insert into public.fee_rules (id, campus_id, name, status, schedule_paise, effective_from)
values
  ('f0000000-0000-4000-8000-000000000001', 'quad-demo-campus', 'Illustrative pooled delivery', 'active', '{4000,2000,1000,0}', '2026-12-01T00:00:00Z'),
  ('f0000000-0000-4000-8000-000000000002', 'quad-north-campus', 'Illustrative pooled delivery', 'active', '{4000,2000,1000,0}', '2026-12-01T00:00:00Z')
on conflict (id) do nothing;

insert into public.onboarding_tasks (id, campus_id, label, detail, sort_order)
select c.id || '-' || t.slug, c.id, t.label, t.detail, t.sort_order
from public.campuses c
cross join (values
  ('hub-signage', 'Put up hub signage', 'Pickup hub signs at each gate and lobby.', 0),
  ('staff-briefing', 'Brief hub staff', 'Walk staff through code verification and recovery.', 1),
  ('accessibility-check', 'Check step-free access', 'Confirm every hub has a step-free route and seating.', 2),
  ('first-feedback', 'Collect first feedback', 'Ask ten students about their first pickup.', 3)
) as t (slug, label, detail, sort_order)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- venues, meals and circles
insert into public.public_venues (id, campus_id, hub_id, name, kind, area) values
  ('gate-2-food-court', 'quad-demo-campus', 'gate-2', 'Gate 2 Food Court', 'cafe', 'Near Gate 2'),
  ('central-dining-hall', 'quad-demo-campus', 'gate-2', 'Central Dining Hall', 'dining_hall', 'Academic block, ground floor'),
  ('hostel-b-cafe', 'quad-demo-campus', 'hostel-b', 'Hostel B Café', 'cafe', 'Beside Hostel B reception'),
  ('north-commons', 'quad-north-campus', 'north-gate', 'North Commons', 'dining_hall', 'Near North Gate')
on conflict (id) do nothing;

insert into public.circles (id, campus_id, name, description, restaurant_ids, routine_templates, sort_order) values
  ('late-night-cravings', 'quad-demo-campus', 'Late-night cravings',
   'Biryani and rolls after evening study sessions.', '{midnight-biryani,night-owl-rolls}',
   '[{"preset":"midnight_hunger","title":"Weeknight midnight snack","detail":"Weeknights after 10 pm","time":"22:30","weekdays":[1,2,3,4]}]', 0),
  ('green-plates', 'quad-demo-campus', 'Green plates',
   'Vegetarian thalis and bowls on a budget.', '{green-tiffin,desi-thali-house}',
   '[{"preset":"lunch_break","title":"Weekday veg lunch","detail":"Between morning and afternoon classes","time":"13:00","weekdays":[1,2,3,4,5]}]', 1),
  ('chai-and-momos', 'quad-demo-campus', 'Chai and momos',
   'Evening chai breaks with steamed momos.', '{tapri-chai-corner,momo-junction}',
   '[{"preset":"evening_snacks","title":"Evening chai break","detail":"Most evenings around 5 pm","time":"17:00","weekdays":[1,2,3,4,5]}]', 2),
  ('dosa-mornings', 'quad-demo-campus', 'Dosa mornings',
   'South Indian breakfast before first lecture.', '{campus-dosa-co}',
   '[{"preset":"morning_chai","title":"Breakfast before class","detail":"Weekday mornings","time":"08:15","weekdays":[1,2,3,4,5]}]', 3),
  ('north-regulars', 'quad-north-campus', 'North regulars',
   'Canteen lunch regulars at North Campus.', '{north-canteen}', '[]', 0)
on conflict (id) do nothing;

-- Two college or club meals a day for the next seven campus days. Re-running
-- moves them forward; existing sign-ups stay.
insert into public.dining_events (
  id, campus_id, hub_id, venue_id, title, description, host_kind, host_name, starts_at, ends_at, capacity, circle_ids
)
select 'gate-2-lunch-d' || d, 'quad-demo-campus', 'gate-2', 'central-dining-hall',
       'Community lunch table', 'An open table for anyone eating alone between classes.',
       'college', 'Student Affairs Office',
       quad_private.campus_instant(quad_private.campus_today() + d, 13 * 60),
       quad_private.campus_instant(quad_private.campus_today() + d, 14 * 60), 8, '{green-plates}'::text[]
from generate_series(0, 6) d
union all
select 'chai-circle-d' || d, 'quad-demo-campus', 'gate-2', 'gate-2-food-court',
       'Evening chai meetup', 'The Food Club hosts a relaxed chai break. Bring a friend or come alone.',
       'club', 'Campus Food Club',
       quad_private.campus_instant(quad_private.campus_today() + d, 17 * 60 + 30),
       quad_private.campus_instant(quad_private.campus_today() + d, 18 * 60 + 30), 6, '{chai-and-momos}'::text[]
from generate_series(0, 6) d
union all
select 'north-lunch-d' || d, 'quad-north-campus', 'north-gate', 'north-commons',
       'North Commons lunch', 'An open lunch table at North Commons.',
       'college', 'North Campus Office',
       quad_private.campus_instant(quad_private.campus_today() + d, 13 * 60),
       quad_private.campus_instant(quad_private.campus_today() + d, 14 * 60), 8, '{north-regulars}'::text[]
from generate_series(0, 6) d
on conflict (id) do update set
  starts_at = excluded.starts_at, ends_at = excluded.ends_at, cancelled_at = null;
