-- TISS demo scenario support.
--
-- Simulated pools are display-only in account mode: they are labelled
-- `simulated`, cannot be joined, and expire at their deadline instead of
-- locking into a checkout. Phantom participants can therefore never change a
-- real student's delivery fee. Real students pool with each other as before.
--
-- quad_private.refresh_demo_pools() keeps one open simulated pool at each of
-- six TISS hubs (varied sizes), topping up only what is missing. The
-- maintenance job calls it, so the scenario stays populated.
--
-- Also: a "dinner" routine preset and an "outdoor" venue kind (the New Campus
-- Amphitheatre).

-- ---------------------------------------------------------------------------
-- Simulated pools cannot be joined and never lock
-- ---------------------------------------------------------------------------

select quad_private.patch_function(
  'public.join_pool(uuid, integer, uuid)',
  $from$  if v_pool.status <> 'OPEN' then
    raise exception 'Pool is closed.' using errcode = 'QA431';
  end if;$from$,
  $to$  if v_pool.status <> 'OPEN' then
    raise exception 'Pool is closed.' using errcode = 'QA431';
  end if;
  if v_pool.simulated then
    raise exception 'This is a demo pool with simulated students. Start or join a real pool instead.' using errcode = 'QA431';
  end if;$to$
);

select quad_private.patch_function(
  'quad_private.settle_pool(uuid)',
  $from$v_status := case when v_pool.participants >= 2 then 'LOCKED' else 'EXPIRED' end;$from$,
  $to$v_status := case when v_pool.simulated then 'EXPIRED' when v_pool.participants >= 2 then 'LOCKED' else 'EXPIRED' end;$to$
);

select quad_private.patch_function(
  'quad_private.pool_json(uuid, uuid)',
  $from$      p.status = 'OPEN'
      and p.closes_at > now()$from$,
  $to$      p.status = 'OPEN'
      and not p.simulated
      and p.closes_at > now()$to$
);

create function quad_private.refresh_demo_pools()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  with plan (hub_id, restaurant_id, participants, capacity, minutes) as (
    values
      ('tiss-main-gate', 'midnight-biryani', 3, 4, 25),
      ('tiss-main-quadrangle', 'tapri-chai-corner', 2, 4, 18),
      ('tiss-main-hostel-3', 'night-owl-rolls', 1, 3, 30),
      ('tiss-new-gate', 'campus-dosa-co', 2, 4, 22),
      ('tiss-new-amphitheatre', 'momo-junction', 3, 5, 15),
      ('tiss-new-hostel-5', 'green-tiffin', 1, 4, 35)
  ), inserted as (
    insert into public.pools (restaurant_id, hub_id, status, capacity, participants, closes_at, simulated)
    select p.restaurant_id, p.hub_id, 'OPEN', p.capacity, p.participants, now() + make_interval(mins => p.minutes), true
    from plan p
    where exists (select 1 from public.restaurant_hubs rh where rh.restaurant_id = p.restaurant_id and rh.hub_id = p.hub_id)
      and not exists (
        select 1 from public.pools x
        where x.hub_id = p.hub_id and x.simulated and x.status = 'OPEN' and x.closes_at > now()
      )
    returning 1
  )
  select count(*) into v_count from inserted;
  return v_count;
end;
$$;

select quad_private.patch_function(
  'public.run_maintenance()',
  $from$  begin
    v_reminders := quad_private.process_reminders(null);$from$,
  $to$  begin
    perform quad_private.refresh_demo_pools();
  exception when others then
    v_failures := v_failures + 1;
  end;

  begin
    v_reminders := quad_private.process_reminders(null);$to$
);

-- ---------------------------------------------------------------------------
-- Presets and venue kinds
-- ---------------------------------------------------------------------------

alter table public.routines drop constraint routines_preset_check;
alter table public.routines add constraint routines_preset_check
  check (preset in ('morning_chai', 'lunch_break', 'post_gym', 'evening_snacks', 'dinner', 'midnight_hunger', 'custom'));

alter table public.public_venues drop constraint public_venues_kind_check;
alter table public.public_venues add constraint public_venues_kind_check
  check (kind in ('cafe', 'dining_hall', 'restaurant', 'outdoor'));

revoke execute on all functions in schema quad_private from public, anon, authenticated;
