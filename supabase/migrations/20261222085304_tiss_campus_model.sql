-- TISS Mumbai campus model, campus locations, campus fee rules, simulated
-- pools and the vendor delay contract.
--
-- Institution → Campus → Pickup hub. Campuses gain an optional institution,
-- short and official names and a campus-level reference location with its
-- sources and verification status. Hubs gain `proposed` and optional
-- coordinates that are allowed only once individually verified. Nothing here
-- stores student locations.
--
-- Restaurants keep a home campus (used for admin scope) but may serve hubs on
-- other campuses: the simulated restaurants serve both TISS campuses and the
-- Quad Demo Campus. Pools stay per hub, so the two TISS Main Gates are always
-- different destinations.
--
-- Fee rules: new quotes use the hub campus's active rule (effective now),
-- otherwise the illustrative default. Confirmed quotes are snapshots and are
-- never recomputed, so a rule change cannot raise a confirmed amount.

-- ---------------------------------------------------------------------------
-- Institutions and campus locations
-- ---------------------------------------------------------------------------

create table public.institutions (
  id public.public_id primary key,
  name text not null check (length(name) between 1 and 120),
  full_name text not null check (length(full_name) between 1 and 200),
  city text not null check (length(city) between 1 and 120),
  timezone text not null default 'Asia/Kolkata' check (timezone = 'Asia/Kolkata'),
  created_at timestamptz not null default now()
);

alter table public.campuses
  add column institution_id public.public_id references public.institutions (id),
  add column short_name text check (length(short_name) between 1 and 40),
  add column official_name text check (length(official_name) between 1 and 200),
  add column address text check (length(address) <= 240),
  add column latitude numeric(9, 7) check (latitude between -90 and 90),
  add column longitude numeric(10, 7) check (longitude between -180 and 180),
  add column location_verification text not null default 'unverified'
    check (location_verification in ('verified', 'single_source', 'unverified')),
  add column location_sources jsonb not null default '[]' check (jsonb_typeof(location_sources) = 'array'),
  add column location_checked_at date,
  add constraint campuses_location_pair check ((latitude is null) = (longitude is null)),
  add constraint campuses_location_sourced check (latitude is null or jsonb_array_length(location_sources) > 0);

create index campuses_institution_idx on public.campuses (institution_id);

-- Hub coordinates only when individually verified; proposed hubs have none.
alter table public.campus_hubs
  add column proposed boolean not null default false,
  add column latitude numeric(9, 7) check (latitude between -90 and 90),
  add column longitude numeric(10, 7) check (longitude between -180 and 180),
  add column location_verified_at date,
  add constraint campus_hubs_location_pair check ((latitude is null) = (longitude is null)),
  add constraint campus_hubs_location_verified check (latitude is null or (location_verified_at is not null and not proposed));

alter table public.institutions enable row level security;
grant select on table public.institutions to authenticated;
create policy "Signed-in students read institutions" on public.institutions
  for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Restaurants may serve hubs on more than one campus
-- ---------------------------------------------------------------------------

alter table public.restaurant_hubs drop constraint restaurant_hubs_campus_id_restaurant_id_fkey;
alter table public.restaurant_hubs
  add constraint restaurant_hubs_restaurant_id_fkey
  foreign key (restaurant_id) references public.restaurants (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- Simulated pools are labelled as such
-- ---------------------------------------------------------------------------

alter table public.pools add column simulated boolean not null default false;

create or replace function quad_private.pool_json(p_pool_id uuid, p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'restaurantId', p.restaurant_id,
    'hubId', p.hub_id,
    'status', p.status,
    'closesAt', quad_private.iso(p.closes_at),
    'capacity', p.capacity,
    'participants', p.participants,
    'joined', joined.value,
    'version', p.version,
    'simulated', p.simulated,
    'checkoutStatus', (select c.status from public.checkouts c where c.pool_id = p.id),
    'canJoin',
      p.status = 'OPEN'
      and p.closes_at > now()
      and p.participants < p.capacity
      and not joined.value
      and not exists (
        select 1 from public.pool_members m
        where m.user_id = p_user and m.hub_id = p.hub_id and m.holds_hub
      )
      and coalesce(
        (select c.restaurant_id from public.carts c where c.user_id = p_user and c.hub_id = p.hub_id),
        p.restaurant_id
      ) = p.restaurant_id
  )
  from public.pools p
  cross join lateral (
    select exists (
      select 1 from public.pool_members m
      where m.pool_id = p.id and m.user_id = p_user and m.status = 'ACTIVE'
    ) as value
  ) joined
  where p.id = p_pool_id
$$;

-- ---------------------------------------------------------------------------
-- Campus fee rules in pricing
-- ---------------------------------------------------------------------------

-- The schedule for new quotes at a hub: the campus's active rule once it is
-- effective, else the illustrative default.
create function quad_private.hub_fee_schedule(p_hub_id text)
returns integer[]
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select f.schedule_paise
    from public.fee_rules f
    join public.campus_hubs h on h.campus_id = f.campus_id
    where h.id = p_hub_id and f.status = 'active' and f.effective_from <= now()
  ), array[4000, 2000, 1000, 0])
$$;

create function quad_private.hub_delivery_fee(p_hub_id text, p_participants integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when p_participants <= 0 then null
    else (quad_private.hub_fee_schedule(p_hub_id))[least(p_participants, 4)] end
$$;

-- Exposed so the app quotes carts and pools with the same schedule.
create function public.fee_schedule(p_hub_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rule public.fee_rules%rowtype;
begin
  if not exists (select 1 from public.campus_hubs h where h.id = p_hub_id) then
    raise exception 'That hub does not exist.' using errcode = 'QA404';
  end if;
  select f.* into v_rule from public.fee_rules f join public.campus_hubs h on h.campus_id = f.campus_id
    where h.id = p_hub_id and f.status = 'active' and f.effective_from <= now();
  return jsonb_build_object(
    'schedulePaise', to_jsonb(quad_private.hub_fee_schedule(p_hub_id)),
    'ruleId', v_rule.id,
    'ruleVersion', v_rule.version,
    'illustrative', true
  );
end;
$$;

revoke execute on function public.fee_schedule(text) from public;
grant execute on function public.fee_schedule(text) to anon, authenticated;

-- Rewrites one expression inside an existing function and fails loudly if the
-- expected text is missing, so a drifted definition is never patched blindly.
create function quad_private.patch_function(p_function regprocedure, p_from text, p_to text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_definition text := pg_get_functiondef(p_function);
begin
  if position(p_from in v_definition) = 0 then
    raise exception 'patch_function: % does not contain the expected text', p_function;
  end if;
  execute replace(v_definition, p_from, p_to);
end;
$$;

select quad_private.patch_function(
  'quad_private.compute_quote(uuid)',
  'quad_private.delivery_fee_per_student(v_n)',
  'quad_private.hub_delivery_fee(v_checkout.hub_id, v_n)'
);

select quad_private.patch_function(
  'public.reserve_window(uuid, text, text, jsonb, uuid)',
  'quad_private.delivery_fee_per_student(1)',
  'quad_private.hub_delivery_fee(p_hub_id, 1)'
);

-- ---------------------------------------------------------------------------
-- Vendor delay contract: demand windows carry the capacity row and version
-- needed by POST /api/admin/capacity/:id/delay.
-- ---------------------------------------------------------------------------

select quad_private.patch_function(
  'public.vendor_demand(text)',
  $from$'id', w.id,
        'window',$from$,
  $to$'id', w.id,
        'capacityRowId', w.id,
        'version', w.version,
        'delayMinutes', w.delay_minutes,
        'window',$to$
);

-- Vendors also see unreserved windows starting in the next three hours, so
-- they can report a delay before students book. Windows are generated for
-- today and tomorrow first, as list_slots does.
select quad_private.patch_function(
  'public.vendor_demand(text)',
  'where w.restaurant_id = v_restaurant and w.reserved > 0
        and w.starts_at between now() and now() + interval ''24 hours''',
  'where w.restaurant_id = v_restaurant
        and w.starts_at between now() and now() + interval ''24 hours''
        and (w.reserved > 0 or w.starts_at < now() + interval ''3 hours'')'
);

select quad_private.patch_function(
  'public.vendor_demand(text)',
  'select r.prep_minutes into v_prep from public.restaurants r where r.id = v_restaurant;',
  'select r.prep_minutes into v_prep from public.restaurants r where r.id = v_restaurant;
  perform quad_private.ensure_windows(v_restaurant, rh.hub_id, x.day)
    from public.restaurant_hubs rh
    cross join (values (quad_private.campus_today()), (quad_private.campus_today() + 1)) as x (day)
    where rh.restaurant_id = v_restaurant;'
);

revoke execute on all functions in schema quad_private from public, anon, authenticated;
