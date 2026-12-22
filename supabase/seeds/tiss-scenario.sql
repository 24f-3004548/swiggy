-- TISS Mumbai competition scenario. Runs after supabase/seed.sql and the other
-- seeds on `supabase db reset`; safe to re-run by hand to refresh times.
--
-- Everything here is SIMULATED and labelled as such in the app: meals,
-- circles, demo pools and activity are illustrative, not official TISS
-- programmes or schedules. Venue names use only places named by TISS
-- (the Dining Hall) or by the product brief (the Amphitheatre); no rooms,
-- coordinates or accessibility claims are added.

-- ---------------------------------------------------------------- venues
insert into public.public_venues (id, campus_id, hub_id, name, kind, area) values
  ('tiss-main-dining-hall', 'tiss-main', 'tiss-main-quadrangle', 'Main Campus Dining Hall', 'dining_hall', 'Main Campus'),
  ('tiss-new-amphitheatre-venue', 'tiss-new', 'tiss-new-amphitheatre', 'New Campus Amphitheatre', 'outdoor', 'New Campus')
on conflict (id) do nothing;

-- ---------------------------------------------------------------- circles
insert into public.circles (id, campus_id, name, description, restaurant_ids, routine_templates, sort_order) values
  ('tiss-main-late-night', 'tiss-main', 'Late-night study fuel',
   'Biryani and rolls after library hours.', '{midnight-biryani,night-owl-rolls}',
   '[{"preset":"midnight_hunger","title":"Late-night hunger","detail":"Illustrative: weeknights around 11 pm","time":"23:00","weekdays":[1,2,3,4]}]', 0),
  ('tiss-main-chai-breaks', 'tiss-main', 'Quadrangle chai breaks',
   'Chai and snacks between classes.', '{tapri-chai-corner,momo-junction}',
   '[{"preset":"morning_chai","title":"Morning chai","detail":"Illustrative: weekdays around 8:30 am","time":"08:30","weekdays":[1,2,3,4,5]},{"preset":"evening_snacks","title":"Evening snacks","detail":"Illustrative: weekdays around 5 pm","time":"17:00","weekdays":[1,2,3,4,5]}]', 1),
  ('tiss-main-veg-thali', 'tiss-main', 'Veg thali club',
   'Vegetarian thalis and bowls on a budget.', '{green-tiffin,desi-thali-house}',
   '[{"preset":"lunch_break","title":"Lunch break","detail":"Illustrative: weekdays around 1 pm","time":"13:00","weekdays":[1,2,3,4,5]}]', 2),
  ('tiss-new-dinner-crew', 'tiss-new', 'New Campus dinner crew',
   'Shared dinners for Hostel 5 and 6.', '{campus-dosa-co,desi-thali-house}',
   '[{"preset":"dinner","title":"Dinner","detail":"Illustrative: daily around 8 pm","time":"20:00","weekdays":[0,1,2,3,4,5,6]}]', 0),
  ('tiss-new-momo-mondays', 'tiss-new', 'Amphitheatre momo meetups',
   'Momos and chai at the Amphitheatre.', '{momo-junction,tapri-chai-corner}',
   '[{"preset":"evening_snacks","title":"Evening snacks","detail":"Illustrative: Mondays around 6 pm","time":"18:00","weekdays":[1]}]', 1)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- meals (next seven campus days)
insert into public.dining_events (
  id, campus_id, hub_id, venue_id, title, description, host_kind, host_name, starts_at, ends_at, capacity, circle_ids
)
select 'tiss-main-lunch-d' || d, 'tiss-main', 'tiss-main-quadrangle', 'tiss-main-dining-hall',
       'Open lunch table', 'Illustrative college-hosted table for anyone eating alone between classes.',
       'college', 'Student Affairs (simulated)',
       quad_private.campus_instant(quad_private.campus_today() + d, 13 * 60),
       quad_private.campus_instant(quad_private.campus_today() + d, 14 * 60), 10, '{tiss-main-veg-thali}'::text[]
from generate_series(0, 6) d
union all
select 'tiss-new-momo-d' || d, 'tiss-new', 'tiss-new-amphitheatre', 'tiss-new-amphitheatre-venue',
       'Amphitheatre momo meetup', 'Illustrative club-hosted evening meetup. Come alone or bring a friend.',
       'club', 'Food Club (simulated)',
       quad_private.campus_instant(quad_private.campus_today() + d, 18 * 60),
       quad_private.campus_instant(quad_private.campus_today() + d, 19 * 60), 8, '{tiss-new-momo-mondays}'::text[]
from generate_series(0, 6) d
on conflict (id) do update set
  starts_at = excluded.starts_at, ends_at = excluded.ends_at, cancelled_at = null;

-- ---------------------------------------------------------------- simulated pools
select quad_private.refresh_demo_pools();
