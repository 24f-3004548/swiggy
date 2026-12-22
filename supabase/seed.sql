-- GENERATED from src/lib/marketplace/demo-catalog.ts. Do not edit by hand.
-- Regenerate: pnpm test:run tests/unit/marketplace/seed.test.ts -u
-- Simulated catalog for local development. Safe to rerun.

insert into public.institutions (id, name, full_name, city, timezone) values
  ('tiss-mumbai', 'TISS Mumbai', 'Tata Institute of Social Sciences', 'Deonar, Mumbai', 'Asia/Kolkata')
on conflict (id) do update set
  name = excluded.name, full_name = excluded.full_name, city = excluded.city, timezone = excluded.timezone;

insert into public.campuses (
  id, name, simulated, institution_id, short_name, official_name,
  address, latitude, longitude, location_verification, location_sources, location_checked_at
) values
  ('tiss-main', 'TISS Mumbai Main Campus', true, 'tiss-mumbai', 'Main Campus', null, 'V.N. Purav Marg, Deonar, Mumbai 400088 (opposite Deonar Bus Depot)', 19.0442812, 72.9125607, 'verified', '[{"name":"OpenStreetMap","url":"https://www.openstreetmap.org/way/302858264","reference":"way 302858264, \"Tata Institute of Social Sciences (TISS)\" (polygon centroid)","latitude":19.0442812,"longitude":72.9125607},{"name":"Wikipedia (Wikidata coordinates)","url":"https://en.wikipedia.org/wiki/Tata_Institute_of_Social_Sciences","reference":"institution coordinates 19°02′39″N 72°54′45″E","latitude":19.044257,"longitude":72.912494},{"name":"TISS admissions: About Mumbai Campus","url":"https://admissions.tiss.ac.in/view/6/admissions/about-campuses/about-mumbai-campus/","reference":"address and landmark (opposite Deonar Bus Depot on V.N. Purav Marg)","latitude":null,"longitude":null}]'::jsonb, '2026-12-22'::date),
  ('tiss-new', 'TISS Mumbai New Campus', true, 'tiss-mumbai', 'New Campus', 'Malti and Jal A.D. Naoroji Campus Annexe', 'Deonar Farms Road, Deonar, Mumbai (next to the BARC Hospital Gate)', 19.0407254, 72.9128227, 'single_source', '[{"name":"OpenStreetMap","url":"https://www.openstreetmap.org/way/122294390","reference":"way 122294390, \"Tata Institute of Social Sciences, New Campus\" (polygon centroid)","latitude":19.0407254,"longitude":72.9128227},{"name":"TISS official location map","url":"https://tiss.ac.in/uploads/files/LocationmapTISS.pdf","reference":"\"next to the BARC Hospital Gate on Deonar Farm Road\" (no coordinates)","latitude":null,"longitude":null}]'::jsonb, '2026-12-22'::date),
  ('quad-demo-campus', 'Quad Demo Campus', true, null, null, null, null, null, null, 'unverified', '[]'::jsonb, null)
on conflict (id) do update set
  name = excluded.name, simulated = excluded.simulated, institution_id = excluded.institution_id,
  short_name = excluded.short_name, official_name = excluded.official_name, address = excluded.address,
  latitude = excluded.latitude, longitude = excluded.longitude,
  location_verification = excluded.location_verification, location_sources = excluded.location_sources,
  location_checked_at = excluded.location_checked_at;

insert into public.campus_hubs (id, campus_id, name, location, access, sort_order, proposed) values
  ('tiss-main-gate', 'tiss-main', 'Main Gate', 'Proposed pickup point', 'Access details not yet verified', 0, true),
  ('tiss-main-back-gate', 'tiss-main', 'Back Gate', 'Proposed pickup point', 'Access details not yet verified', 1, true),
  ('tiss-main-quadrangle', 'tiss-main', 'Quadrangle', 'Proposed pickup point', 'Access details not yet verified', 2, true),
  ('tiss-main-hostel-1', 'tiss-main', 'Hostel 1', 'Proposed pickup point', 'Access details not yet verified', 3, true),
  ('tiss-main-hostel-2', 'tiss-main', 'Hostel 2', 'Proposed pickup point', 'Access details not yet verified', 4, true),
  ('tiss-main-hostel-3', 'tiss-main', 'Hostel 3', 'Proposed pickup point', 'Access details not yet verified', 5, true),
  ('tiss-main-hostel-4', 'tiss-main', 'Hostel 4', 'Proposed pickup point', 'Access details not yet verified', 6, true),
  ('tiss-new-gate', 'tiss-new', 'Main Gate', 'Proposed pickup point', 'Access details not yet verified', 0, true),
  ('tiss-new-amphitheatre', 'tiss-new', 'Amphitheatre', 'Proposed pickup point', 'Access details not yet verified', 1, true),
  ('tiss-new-hostel-5', 'tiss-new', 'Hostel 5', 'Proposed pickup point', 'Access details not yet verified', 2, true),
  ('tiss-new-hostel-6', 'tiss-new', 'Hostel 6', 'Proposed pickup point', 'Access details not yet verified', 3, true),
  ('gate-2', 'quad-demo-campus', 'Gate 2', 'Main gate security desk', 'Step-free, lit and staffed through the night', 0, false),
  ('hostel-b', 'quad-demo-campus', 'Hostel B Lobby', 'Ground-floor lobby beside reception', 'Step-free entrance from the east path', 1, false)
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, location = excluded.location,
  access = excluded.access, sort_order = excluded.sort_order, proposed = excluded.proposed;

insert into public.restaurants (id, campus_id, name, cuisines, simulated, sort_order) values
  ('midnight-biryani', 'quad-demo-campus', 'Midnight Biryani', array['Biryani', 'Rice bowls']::text[], true, 0),
  ('campus-dosa-co', 'quad-demo-campus', 'Campus Dosa Co.', array['South Indian', 'Breakfast']::text[], true, 1),
  ('night-owl-rolls', 'quad-demo-campus', 'Night Owl Rolls', array['Rolls', 'Street food']::text[], true, 2),
  ('green-tiffin', 'quad-demo-campus', 'Green Tiffin', array['Healthy', 'Salads']::text[], true, 3),
  ('momo-junction', 'quad-demo-campus', 'Momo Junction', array['Momos', 'Chinese']::text[], true, 4),
  ('tapri-chai-corner', 'quad-demo-campus', 'Tapri Chai Corner', array['Beverages', 'Snacks']::text[], true, 5),
  ('sweet-tooth', 'quad-demo-campus', 'Sweet Tooth', array['Desserts']::text[], true, 6),
  ('desi-thali-house', 'quad-demo-campus', 'Desi Thali House', array['North Indian', 'Thali']::text[], true, 7)
on conflict (id) do update set
  campus_id = excluded.campus_id, name = excluded.name, cuisines = excluded.cuisines,
  simulated = excluded.simulated, sort_order = excluded.sort_order;

insert into public.restaurant_campuses (restaurant_id, campus_id) values
  ('midnight-biryani', 'quad-demo-campus'),
  ('midnight-biryani', 'tiss-main'),
  ('midnight-biryani', 'tiss-new'),
  ('campus-dosa-co', 'quad-demo-campus'),
  ('campus-dosa-co', 'tiss-main'),
  ('campus-dosa-co', 'tiss-new'),
  ('night-owl-rolls', 'quad-demo-campus'),
  ('night-owl-rolls', 'tiss-main'),
  ('night-owl-rolls', 'tiss-new'),
  ('green-tiffin', 'quad-demo-campus'),
  ('green-tiffin', 'tiss-main'),
  ('green-tiffin', 'tiss-new'),
  ('momo-junction', 'quad-demo-campus'),
  ('momo-junction', 'tiss-main'),
  ('momo-junction', 'tiss-new'),
  ('tapri-chai-corner', 'quad-demo-campus'),
  ('tapri-chai-corner', 'tiss-main'),
  ('tapri-chai-corner', 'tiss-new'),
  ('sweet-tooth', 'quad-demo-campus'),
  ('sweet-tooth', 'tiss-main'),
  ('sweet-tooth', 'tiss-new'),
  ('desi-thali-house', 'quad-demo-campus'),
  ('desi-thali-house', 'tiss-main'),
  ('desi-thali-house', 'tiss-new')
on conflict do nothing;

insert into public.restaurant_hubs (campus_id, restaurant_id, hub_id) values
  ('quad-demo-campus', 'midnight-biryani', 'gate-2'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-gate'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-back-gate'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-quadrangle'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-hostel-1'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-hostel-2'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-hostel-3'),
  ('tiss-main', 'midnight-biryani', 'tiss-main-hostel-4'),
  ('tiss-new', 'midnight-biryani', 'tiss-new-gate'),
  ('tiss-new', 'midnight-biryani', 'tiss-new-amphitheatre'),
  ('tiss-new', 'midnight-biryani', 'tiss-new-hostel-5'),
  ('tiss-new', 'midnight-biryani', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'campus-dosa-co', 'gate-2'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-gate'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-back-gate'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-quadrangle'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-hostel-1'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-hostel-2'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-hostel-3'),
  ('tiss-main', 'campus-dosa-co', 'tiss-main-hostel-4'),
  ('tiss-new', 'campus-dosa-co', 'tiss-new-gate'),
  ('tiss-new', 'campus-dosa-co', 'tiss-new-amphitheatre'),
  ('tiss-new', 'campus-dosa-co', 'tiss-new-hostel-5'),
  ('tiss-new', 'campus-dosa-co', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'night-owl-rolls', 'gate-2'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-gate'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-back-gate'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-quadrangle'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-hostel-1'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-hostel-2'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-hostel-3'),
  ('tiss-main', 'night-owl-rolls', 'tiss-main-hostel-4'),
  ('tiss-new', 'night-owl-rolls', 'tiss-new-gate'),
  ('tiss-new', 'night-owl-rolls', 'tiss-new-amphitheatre'),
  ('tiss-new', 'night-owl-rolls', 'tiss-new-hostel-5'),
  ('tiss-new', 'night-owl-rolls', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'green-tiffin', 'gate-2'),
  ('tiss-main', 'green-tiffin', 'tiss-main-gate'),
  ('tiss-main', 'green-tiffin', 'tiss-main-back-gate'),
  ('tiss-main', 'green-tiffin', 'tiss-main-quadrangle'),
  ('tiss-main', 'green-tiffin', 'tiss-main-hostel-1'),
  ('tiss-main', 'green-tiffin', 'tiss-main-hostel-2'),
  ('tiss-main', 'green-tiffin', 'tiss-main-hostel-3'),
  ('tiss-main', 'green-tiffin', 'tiss-main-hostel-4'),
  ('tiss-new', 'green-tiffin', 'tiss-new-gate'),
  ('tiss-new', 'green-tiffin', 'tiss-new-amphitheatre'),
  ('tiss-new', 'green-tiffin', 'tiss-new-hostel-5'),
  ('tiss-new', 'green-tiffin', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'momo-junction', 'gate-2'),
  ('tiss-main', 'momo-junction', 'tiss-main-gate'),
  ('tiss-main', 'momo-junction', 'tiss-main-back-gate'),
  ('tiss-main', 'momo-junction', 'tiss-main-quadrangle'),
  ('tiss-main', 'momo-junction', 'tiss-main-hostel-1'),
  ('tiss-main', 'momo-junction', 'tiss-main-hostel-2'),
  ('tiss-main', 'momo-junction', 'tiss-main-hostel-3'),
  ('tiss-main', 'momo-junction', 'tiss-main-hostel-4'),
  ('tiss-new', 'momo-junction', 'tiss-new-gate'),
  ('tiss-new', 'momo-junction', 'tiss-new-amphitheatre'),
  ('tiss-new', 'momo-junction', 'tiss-new-hostel-5'),
  ('tiss-new', 'momo-junction', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'tapri-chai-corner', 'gate-2'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-gate'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-back-gate'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-quadrangle'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-hostel-1'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-hostel-2'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-hostel-3'),
  ('tiss-main', 'tapri-chai-corner', 'tiss-main-hostel-4'),
  ('tiss-new', 'tapri-chai-corner', 'tiss-new-gate'),
  ('tiss-new', 'tapri-chai-corner', 'tiss-new-amphitheatre'),
  ('tiss-new', 'tapri-chai-corner', 'tiss-new-hostel-5'),
  ('tiss-new', 'tapri-chai-corner', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'sweet-tooth', 'gate-2'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-gate'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-back-gate'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-quadrangle'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-hostel-1'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-hostel-2'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-hostel-3'),
  ('tiss-main', 'sweet-tooth', 'tiss-main-hostel-4'),
  ('tiss-new', 'sweet-tooth', 'tiss-new-gate'),
  ('tiss-new', 'sweet-tooth', 'tiss-new-amphitheatre'),
  ('tiss-new', 'sweet-tooth', 'tiss-new-hostel-5'),
  ('tiss-new', 'sweet-tooth', 'tiss-new-hostel-6'),
  ('quad-demo-campus', 'desi-thali-house', 'gate-2'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-gate'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-back-gate'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-quadrangle'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-hostel-1'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-hostel-2'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-hostel-3'),
  ('tiss-main', 'desi-thali-house', 'tiss-main-hostel-4'),
  ('tiss-new', 'desi-thali-house', 'tiss-new-gate'),
  ('tiss-new', 'desi-thali-house', 'tiss-new-amphitheatre'),
  ('tiss-new', 'desi-thali-house', 'tiss-new-hostel-5'),
  ('tiss-new', 'desi-thali-house', 'tiss-new-hostel-6')
on conflict do nothing;

insert into public.menu_items (
  id, restaurant_id, name, description, dietary, spicy,
  price_paise, packaging_paise, tax_paise, available, sort_order,
  category, filling, high_protein
) values
  ('spicy-paneer-rice-bowl', 'midnight-biryani', 'Spicy Paneer Rice Bowl', 'Paneer tikka over masala rice with onion salad and mint chutney.', 'vegetarian', true, 12900, 500, 600, true, 0, 'Rice bowls', true, true),
  ('veg-dum-biryani', 'midnight-biryani', 'Veg Dum Biryani', 'Slow-cooked basmati with seasonal vegetables, fried onion and raita.', 'vegetarian', false, 14900, 500, 700, true, 1, 'Biryani', true, false),
  ('chicken-dum-biryani', 'midnight-biryani', 'Chicken Dum Biryani', 'Hyderabadi-style chicken biryani with salan and boiled egg.', 'non-vegetarian', true, 18900, 500, 900, true, 2, 'Biryani', true, true),
  ('mutton-biryani', 'midnight-biryani', 'Mutton Biryani', 'Slow-cooked mutton biryani. Sold out for tonight.', 'non-vegetarian', true, 24900, 500, 1200, false, 3, 'Biryani', true, true),
  ('masala-dosa', 'campus-dosa-co', 'Masala Dosa', 'Crisp rice crêpe with potato masala, sambar and coconut chutney.', 'vegetarian', false, 8900, 300, 450, true, 4, 'South Indian', true, false),
  ('ghee-podi-idli', 'campus-dosa-co', 'Ghee Podi Idli', 'Mini idlis tossed in ghee and gunpowder spice.', 'vegetarian', true, 6900, 300, 350, true, 5, 'South Indian', false, false),
  ('jain-plain-dosa', 'campus-dosa-co', 'Jain Plain Dosa', 'Plain dosa with tomato chutney. No onion, garlic or root vegetables.', 'jain', false, 7900, 300, 400, true, 6, 'South Indian', false, false),
  ('egg-kathi-roll', 'night-owl-rolls', 'Egg Kathi Roll', 'Double-egg paratha roll with onion, green chutney and chilli.', 'eggetarian', true, 7900, 300, 400, true, 7, 'Rolls', false, true),
  ('paneer-tikka-roll', 'night-owl-rolls', 'Paneer Tikka Roll', 'Charred paneer tikka, pickled onion and mint mayo in a paratha.', 'vegetarian', false, 9900, 300, 500, true, 8, 'Rolls', false, true),
  ('chicken-tikka-roll', 'night-owl-rolls', 'Chicken Tikka Roll', 'Smoky chicken tikka with onion and green chutney.', 'non-vegetarian', true, 10900, 300, 550, true, 9, 'Rolls', false, true),
  ('vegan-buddha-bowl', 'green-tiffin', 'Vegan Buddha Bowl', 'Millet, roasted chickpeas, greens and peanut-lime dressing.', 'vegan', false, 16900, 500, 850, true, 10, 'Healthy', true, true),
  ('chana-chaat-salad', 'green-tiffin', 'Chana Chaat Salad', 'Black chana, cucumber, tomato, lemon and chaat masala.', 'vegan', true, 7500, 300, 375, true, 11, 'Salads', false, true),
  ('veg-steamed-momos', 'momo-junction', 'Veg Steamed Momos', 'Eight steamed dumplings with cabbage and carrot, red chutney on the side.', 'vegetarian', false, 6900, 300, 350, true, 12, 'Momos', false, false),
  ('paneer-fried-momos', 'momo-junction', 'Paneer Fried Momos', 'Crisp fried paneer momos tossed in schezwan chilli.', 'vegetarian', true, 8900, 300, 450, true, 13, 'Momos', false, true),
  ('chicken-tandoori-momos', 'momo-junction', 'Chicken Tandoori Momos', 'Chicken momos finished in the tandoor with mint mayo.', 'non-vegetarian', true, 10900, 300, 550, true, 14, 'Momos', false, true),
  ('veg-hakka-noodles', 'momo-junction', 'Veg Hakka Noodles', 'Wok-tossed noodles with vegetables and soy.', 'vegetarian', false, 9900, 400, 500, true, 15, 'Chinese', true, false),
  ('masala-chai', 'tapri-chai-corner', 'Masala Chai', 'Cutting chai with ginger and cardamom.', 'vegetarian', false, 2000, 200, 100, true, 16, 'Beverages', false, false),
  ('cold-coffee', 'tapri-chai-corner', 'Cold Coffee', 'Blended iced coffee with milk.', 'vegetarian', false, 6900, 300, 350, true, 17, 'Beverages', false, false),
  ('sweet-lassi', 'tapri-chai-corner', 'Sweet Lassi', 'Thick sweet yoghurt drink.', 'vegetarian', false, 5900, 300, 300, true, 18, 'Beverages', false, false),
  ('vada-pav', 'tapri-chai-corner', 'Vada Pav', 'Spiced potato fritter in a pav with dry garlic chutney.', 'vegetarian', true, 3500, 200, 200, true, 19, 'Snacks', false, false),
  ('samosa-plate', 'tapri-chai-corner', 'Samosa Plate', 'Two Punjabi samosas with tamarind and mint chutney.', 'vegetarian', true, 4000, 200, 200, true, 20, 'Snacks', false, false),
  ('gulab-jamun', 'sweet-tooth', 'Gulab Jamun', 'Two warm gulab jamuns in cardamom syrup.', 'vegetarian', false, 4900, 200, 250, true, 21, 'Desserts', false, false),
  ('chocolate-brownie', 'sweet-tooth', 'Chocolate Brownie', 'Fudgy brownie with a chocolate drizzle.', 'eggetarian', false, 7900, 300, 400, true, 22, 'Desserts', false, false),
  ('coconut-ladoo', 'sweet-tooth', 'Coconut Ladoo', 'Three coconut and jaggery ladoos.', 'vegan', false, 5500, 200, 300, true, 23, 'Desserts', false, false),
  ('veg-thali', 'desi-thali-house', 'Veg Thali', 'Dal, two sabzis, rice, three rotis, salad and pickle.', 'vegetarian', false, 13900, 500, 700, true, 24, 'Thali', true, false),
  ('rajma-chawal', 'desi-thali-house', 'Rajma Chawal', 'Slow-cooked kidney bean curry with steamed rice.', 'vegetarian', false, 9900, 400, 500, true, 25, 'North Indian', true, true),
  ('chole-bhature', 'desi-thali-house', 'Chole Bhature', 'Spiced chickpea curry with two bhature and onion.', 'vegetarian', true, 10900, 400, 550, true, 26, 'North Indian', true, false),
  ('egg-curry-rice', 'desi-thali-house', 'Egg Curry Rice', 'Two eggs in onion-tomato masala with jeera rice.', 'eggetarian', true, 11900, 400, 600, true, 27, 'North Indian', true, true),
  ('chicken-thali', 'desi-thali-house', 'Chicken Thali', 'Chicken curry, dal, rice, two rotis and salad.', 'non-vegetarian', true, 17900, 500, 900, true, 28, 'Thali', true, true),
  ('jain-dal-khichdi', 'desi-thali-house', 'Jain Dal Khichdi', 'Moong dal khichdi with ghee. No onion, garlic or root vegetables.', 'jain', false, 8900, 400, 450, true, 29, 'North Indian', true, false)
on conflict (id) do update set
  restaurant_id = excluded.restaurant_id, name = excluded.name,
  description = excluded.description, dietary = excluded.dietary, spicy = excluded.spicy,
  price_paise = excluded.price_paise, packaging_paise = excluded.packaging_paise,
  tax_paise = excluded.tax_paise, available = excluded.available,
  sort_order = excluded.sort_order, category = excluded.category,
  filling = excluded.filling, high_protein = excluded.high_protein;

insert into public.restaurant_offers (restaurant_id, label, min_subtotal_paise, discount_paise) values
  ('midnight-biryani', 'Simulated offer: ₹50 off pool orders from ₹400', 40000, 5000),
  ('campus-dosa-co', 'Simulated offer: ₹30 off pool orders from ₹250', 25000, 3000)
on conflict (restaurant_id) do update set
  label = excluded.label, min_subtotal_paise = excluded.min_subtotal_paise,
  discount_paise = excluded.discount_paise;
