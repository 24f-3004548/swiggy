-- GENERATED from src/lib/marketplace/demo-catalog.ts. Do not edit by hand.
-- Regenerate: pnpm test:run tests/unit/marketplace/seed.test.ts -u
-- Simulated catalog for local development. Safe to rerun.

insert into public.campuses (id, name, simulated) values
  ('quad-demo-campus', 'Quad Demo Campus', true)
on conflict (id) do update set name = excluded.name, simulated = excluded.simulated;

insert into public.campus_hubs (id, campus_id, name, location, access, sort_order) values
  ('gate-2', 'quad-demo-campus', 'Gate 2', 'Main gate security desk', 'Step-free, lit and staffed through the night', 0),
  ('hostel-b', 'quad-demo-campus', 'Hostel B Lobby', 'Ground-floor lobby beside reception', 'Step-free entrance from the east path', 1)
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, location = excluded.location,
  access = excluded.access, sort_order = excluded.sort_order;

insert into public.restaurants (id, campus_id, name, cuisines, simulated, sort_order) values
  ('midnight-biryani', 'quad-demo-campus', 'Midnight Biryani', array['Biryani', 'Rice bowls']::text[], true, 0),
  ('campus-dosa-co', 'quad-demo-campus', 'Campus Dosa Co.', array['South Indian', 'Breakfast']::text[], true, 1),
  ('night-owl-rolls', 'quad-demo-campus', 'Night Owl Rolls', array['Rolls', 'Street food']::text[], true, 2),
  ('green-tiffin', 'quad-demo-campus', 'Green Tiffin', array['Healthy', 'Salads']::text[], true, 3)
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, cuisines = excluded.cuisines,
  simulated = excluded.simulated, sort_order = excluded.sort_order;

insert into public.restaurant_hubs (campus_id, restaurant_id, hub_id) values
  ('quad-demo-campus', 'midnight-biryani', 'gate-2'),
  ('quad-demo-campus', 'campus-dosa-co', 'gate-2'),
  ('quad-demo-campus', 'night-owl-rolls', 'gate-2'),
  ('quad-demo-campus', 'green-tiffin', 'gate-2')
on conflict do nothing;

insert into public.menu_items (
  id, restaurant_id, name, description, dietary, spicy,
  price_paise, packaging_paise, tax_paise, available, sort_order
) values
  ('spicy-paneer-rice-bowl', 'midnight-biryani', 'Spicy Paneer Rice Bowl', 'Paneer tikka over masala rice with onion salad and mint chutney.', 'vegetarian', true, 12900, 500, 600, true, 0),
  ('veg-dum-biryani', 'midnight-biryani', 'Veg Dum Biryani', 'Slow-cooked basmati with seasonal vegetables, fried onion and raita.', 'vegetarian', false, 14900, 500, 700, true, 1),
  ('chicken-dum-biryani', 'midnight-biryani', 'Chicken Dum Biryani', 'Hyderabadi-style chicken biryani with salan and boiled egg.', 'non-vegetarian', true, 18900, 500, 900, true, 2),
  ('mutton-biryani', 'midnight-biryani', 'Mutton Biryani', 'Slow-cooked mutton biryani. Sold out for tonight.', 'non-vegetarian', true, 24900, 500, 1200, false, 3),
  ('masala-dosa', 'campus-dosa-co', 'Masala Dosa', 'Crisp rice crêpe with potato masala, sambar and coconut chutney.', 'vegetarian', false, 8900, 300, 450, true, 4),
  ('ghee-podi-idli', 'campus-dosa-co', 'Ghee Podi Idli', 'Mini idlis tossed in ghee and gunpowder spice.', 'vegetarian', true, 6900, 300, 350, true, 5),
  ('jain-plain-dosa', 'campus-dosa-co', 'Jain Plain Dosa', 'Plain dosa with tomato chutney. No onion, garlic or root vegetables.', 'jain', false, 7900, 300, 400, true, 6),
  ('egg-kathi-roll', 'night-owl-rolls', 'Egg Kathi Roll', 'Double-egg paratha roll with onion, green chutney and chilli.', 'eggetarian', true, 7900, 300, 400, true, 7),
  ('paneer-tikka-roll', 'night-owl-rolls', 'Paneer Tikka Roll', 'Charred paneer tikka, pickled onion and mint mayo in a paratha.', 'vegetarian', false, 9900, 300, 500, true, 8),
  ('chicken-tikka-roll', 'night-owl-rolls', 'Chicken Tikka Roll', 'Smoky chicken tikka with onion and green chutney.', 'non-vegetarian', true, 10900, 300, 550, true, 9),
  ('vegan-buddha-bowl', 'green-tiffin', 'Vegan Buddha Bowl', 'Millet, roasted chickpeas, greens and peanut-lime dressing.', 'vegan', false, 16900, 500, 850, true, 10),
  ('chana-chaat-salad', 'green-tiffin', 'Chana Chaat Salad', 'Black chana, cucumber, tomato, lemon and chaat masala.', 'vegan', true, 7500, 300, 375, true, 11)
on conflict (id) do update set
  restaurant_id = excluded.restaurant_id, name = excluded.name,
  description = excluded.description, dietary = excluded.dietary, spicy = excluded.spicy,
  price_paise = excluded.price_paise, packaging_paise = excluded.packaging_paise,
  tax_paise = excluded.tax_paise, available = excluded.available,
  sort_order = excluded.sort_order;

insert into public.restaurant_offers (restaurant_id, label, min_subtotal_paise, discount_paise) values
  ('midnight-biryani', 'Simulated offer: ₹50 off pool orders from ₹400', 40000, 5000),
  ('campus-dosa-co', 'Simulated offer: ₹30 off pool orders from ₹250', 25000, 3000)
on conflict (restaurant_id) do update set
  label = excluded.label, min_subtotal_paise = excluded.min_subtotal_paise,
  discount_paise = excluded.discount_paise;
