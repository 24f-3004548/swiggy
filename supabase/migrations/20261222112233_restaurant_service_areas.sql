-- Restaurant service areas and campus-scoped restaurant management.
--
-- A restaurant has one identity (restaurants row, home campus for menu and
-- identity) and explicit service areas: one restaurant_campuses row per
-- campus it serves, holding that campus's operational status and preparation
-- time. Hubs it serves must be on a served campus. Campus admins manage only
-- their campuses' service areas and windows; menu items stay with the vendor
-- or the home campus admin, so a TISS admin cannot change what another
-- campus sees.
--
-- Fixes: windows at TISS hubs were stamped with the restaurant's home campus
-- instead of the hub's campus, which hid them from TISS admins. Windows now
-- carry the hub's campus, and existing rows are corrected.

-- ---------------------------------------------------------------------------
-- Service areas
-- ---------------------------------------------------------------------------

create table public.restaurant_campuses (
  restaurant_id public.public_id not null references public.restaurants (id) on delete cascade,
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  status text not null default 'live' check (status in ('live', 'paused', 'offboarded')),
  -- Campus override of typical preparation time; null uses the restaurant's.
  prep_minutes integer check (prep_minutes between 1 and 180),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, campus_id)
);

create index restaurant_campuses_campus_idx on public.restaurant_campuses (campus_id);

insert into public.restaurant_campuses (restaurant_id, campus_id, status, prep_minutes)
select distinct rh.restaurant_id, rh.campus_id, r.status, null::integer
from public.restaurant_hubs rh
join public.restaurants r on r.id = rh.restaurant_id
on conflict do nothing;

-- Home campuses are service areas too (menu identity lives there).
insert into public.restaurant_campuses (restaurant_id, campus_id, status)
select r.id, r.campus_id, r.status from public.restaurants r
on conflict do nothing;

-- A served hub must be on a served campus.
alter table public.restaurant_hubs
  add constraint restaurant_hubs_service_area_fkey
  foreign key (restaurant_id, campus_id) references public.restaurant_campuses (restaurant_id, campus_id)
  on delete cascade;

alter table public.restaurant_campuses enable row level security;
grant select on table public.restaurant_campuses to authenticated;
create policy "Signed-in students read service areas" on public.restaurant_campuses
  for select to authenticated using (true);

-- Vendors are assigned per service area (a vendor may run one restaurant on several campuses).
alter table quad_private.role_assignments drop constraint role_assignments_campus_id_restaurant_id_fkey;
alter table quad_private.role_assignments
  add constraint role_assignments_service_area_fkey
  foreign key (restaurant_id, campus_id) references public.restaurant_campuses (restaurant_id, campus_id)
  on delete cascade;

-- Effective status at a hub: the restaurant's own status and its service area on the hub's campus.
create function quad_private.restaurant_live_at(p_restaurant text, p_hub text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.restaurants r
    join public.campus_hubs h on h.id = p_hub
    join public.restaurant_campuses rc on rc.restaurant_id = r.id and rc.campus_id = h.campus_id
    where r.id = p_restaurant and r.status = 'live' and rc.status = 'live'
  )
$$;

-- Window management: the restaurant's vendor, or an admin of the window's campus.
create function quad_private.can_manage_window(p_user uuid, p_window public.service_windows)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from quad_private.role_assignments r
    where r.user_id = p_user
      and ((r.role = 'vendor' and r.restaurant_id = p_window.restaurant_id)
           or (r.role = 'admin' and r.campus_id = p_window.campus_id))
  )
$$;

-- ---------------------------------------------------------------------------
-- Windows carry the hub's campus
-- ---------------------------------------------------------------------------

select quad_private.patch_function(
  'quad_private.ensure_windows(text, text, date)',
  'select r.campus_id, rc.restaurant_id, rh.hub_id,',
  'select rh.campus_id, rc.restaurant_id, rh.hub_id,'
);

update public.service_windows w set campus_id = h.campus_id
from public.campus_hubs h
where h.id = w.hub_id and w.campus_id <> h.campus_id;

update public.scheduled_reservations r set campus_id = h.campus_id
from public.campus_hubs h
where h.id = r.hub_id and r.campus_id <> h.campus_id;

select quad_private.patch_function(
  'quad_private.assert_zero_wait(uuid, text, text)',
  $from$if v_hub.status <> 'open' or v_restaurant.status <> 'live' then$from$,
  $to$if v_hub.status <> 'open' or not quad_private.restaurant_live_at(p_restaurant, p_hub) then$to$
);

select quad_private.patch_function(
  'public.delay_window(uuid, integer, text, integer, uuid)',
  'if not quad_private.can_vend(v_user, v_window.restaurant_id) then',
  'if not quad_private.can_manage_window(v_user, v_window) then'
);

-- ---------------------------------------------------------------------------
-- Admin: restaurants are listed and edited per service area ("campus:restaurant")
-- ---------------------------------------------------------------------------

select quad_private.patch_function(
  'quad_private.admin_row(text, text)',
  $from$      return (select jsonb_build_object(
        'id', r.id, 'version', r.version, 'updatedAt', quad_private.iso(r.updated_at),
        'name', r.name, 'campusName', c.name, 'status', r.status, 'prepMinutes', r.prep_minutes
      ) from public.restaurants r join public.campuses c on c.id = r.campus_id where r.id = p_id);$from$,
  $to$      return (select jsonb_build_object(
        'id', rc.campus_id || ':' || rc.restaurant_id, 'version', rc.version, 'updatedAt', quad_private.iso(rc.updated_at),
        'restaurantId', r.id, 'campusId', rc.campus_id,
        'name', r.name, 'campusName', c.name, 'status', rc.status,
        'prepMinutes', coalesce(rc.prep_minutes, r.prep_minutes),
        'homeCampus', r.campus_id = rc.campus_id
      ) from public.restaurant_campuses rc
        join public.restaurants r on r.id = rc.restaurant_id
        join public.campuses c on c.id = rc.campus_id
      where rc.campus_id || ':' || rc.restaurant_id = p_id);$to$
);

select quad_private.patch_function(
  'quad_private.admin_ids(text, text[])',
  $from$when 'restaurants' then return query select r.id::text from public.restaurants r where r.campus_id = any (p_campuses);$from$,
  $to$when 'restaurants' then return query select rc.campus_id || ':' || rc.restaurant_id from public.restaurant_campuses rc where rc.campus_id = any (p_campuses);$to$
);

select quad_private.patch_function(
  'public.admin_update(text, text, jsonb, integer, uuid)',
  $from$      select r.campus_id, r.version into v_campus, v_version from public.restaurants r where r.id = p_id for update;$from$,
  $to$      select rc.campus_id, rc.version into v_campus, v_version from public.restaurant_campuses rc
        where rc.campus_id || ':' || rc.restaurant_id = p_id for update;$to$
);

select quad_private.patch_function(
  'public.admin_update(text, text, jsonb, integer, uuid)',
  $from$        update public.restaurants r set
          status = coalesce(p_patch ->> 'status', r.status),
          prep_minutes = coalesce((p_patch ->> 'prepMinutes')::integer, r.prep_minutes),
          version = r.version + 1, updated_at = now()
        where r.id = p_id;$from$,
  $to$        update public.restaurant_campuses rc set
          status = coalesce(p_patch ->> 'status', rc.status),
          prep_minutes = coalesce((p_patch ->> 'prepMinutes')::integer, rc.prep_minutes),
          version = rc.version + 1, updated_at = now()
        where rc.campus_id || ':' || rc.restaurant_id = p_id;$to$
);

revoke execute on all functions in schema quad_private from public, anon, authenticated;
