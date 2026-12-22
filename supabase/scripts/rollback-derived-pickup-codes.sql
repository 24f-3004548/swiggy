-- MANUAL RECOVERY ONLY. Restores a stored pickup_code column if the derived
-- pickup-code migration (20261222055254_staff_pickup_vendor.sql) must be
-- backed out. Not a migration and never run automatically.
--
-- It materializes each bag's CURRENT derived code, so students keep seeing
-- the same code after rollback. Run as postgres inside one transaction, then
-- restore the pre-migration versions of quad_private.order_json,
-- quad_private.place_order and public.order_collect from
-- 20261220221922_autosplit_checkout_orders.sql before reopening pickup.
-- Staff verification functions keep working because they derive codes
-- independently, but should be disabled with the staff_pickup flag until the
-- forward migration is re-applied.
--
--   psql "$DB_URL" -1 -f supabase/scripts/rollback-derived-pickup-codes.sql

alter table public.order_bags add column if not exists pickup_code text;
update public.order_bags b set pickup_code = quad_private.bag_code(b) where b.pickup_code is null;
alter table public.order_bags alter column pickup_code set not null;
alter table public.order_bags add constraint order_bags_pickup_code_check check (pickup_code ~ '^[0-9]{6}$');
