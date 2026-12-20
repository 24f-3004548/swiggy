-- Round 3: Smart Pools, membership, request deduplication and Campus Pulse.
--
-- Pools hold aggregate state only (no student identities), so summaries and
-- Realtime invalidation are safe to share with signed-in students. Membership
-- rows are private to their owner. Every write goes through SECURITY DEFINER
-- functions that derive identity from auth.uid() and run in one transaction.
--
-- Lock order, used everywhere to avoid deadlocks:
--   1. per-student-per-hub advisory lock (quad_private.lock_user_hub)
--   2. pool rows, in id order when settling several
--   3. cart rows
--
-- Errors use custom SQLSTATEs mapped by the API (see Round 2 for QA400-QA424):
--   QA405 unknown_pool        QA406 unknown_restaurant  QA425 cart_conflict
--   QA430 pool_full           QA431 pool_closed         QA432 membership_conflict
--   QA433 request_conflict

create schema if not exists quad_private;
revoke all on schema quad_private from public;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.pools (
  id uuid primary key default gen_random_uuid(),
  restaurant_id public.public_id not null,
  hub_id public.public_id not null,
  status text not null default 'OPEN'
    check (status in ('OPEN', 'LOCKED', 'EXPIRED', 'CANCELLED')),
  capacity integer not null check (capacity between 2 and 8),
  participants integer not null default 0 check (participants between 0 and capacity),
  closes_at timestamptz not null,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The restaurant must serve the hub.
  foreign key (restaurant_id, hub_id) references public.restaurant_hubs (restaurant_id, hub_id),
  -- Terminal states carry no members.
  check (status <> 'CANCELLED' or participants = 0)
);

create index pools_hub_status_closes_idx on public.pools (hub_id, status, closes_at);
create index pools_open_closes_idx on public.pools (closes_at) where status = 'OPEN';
create index pools_restaurant_hub_idx on public.pools (restaurant_id, hub_id);

create table public.pool_members (
  pool_id uuid not null references public.pools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  hub_id public.public_id not null references public.campus_hubs (id),
  status text not null check (status in ('ACTIVE', 'LEFT')),
  -- True while this membership is in an OPEN pool. At most one per student and hub.
  holds_hub boolean not null default false,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (pool_id, user_id),
  check (not holds_hub or status = 'ACTIVE')
);

create unique index pool_members_one_open_pool_per_hub
  on public.pool_members (user_id, hub_id) where holds_hub;
create index pool_members_user_idx on public.pool_members (user_id);
create index pool_members_hub_idx on public.pool_members (hub_id);

-- Client request IDs, so a retried create, join or leave applies at most once.
create table public.pool_requests (
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  action text not null check (action in ('create', 'join', 'leave')),
  pool_id uuid not null references public.pools (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create index pool_requests_pool_idx on public.pool_requests (pool_id);

-- Aggregate campus activity. No pool, student or time finer than a minute.
create table public.pulse_events (
  id uuid primary key default gen_random_uuid(),
  hub_id public.public_id not null references public.campus_hubs (id),
  restaurant_id public.public_id not null references public.restaurants (id),
  participants integer not null check (participants >= 3),
  occurred_at timestamptz not null default date_trunc('minute', now())
);

create index pulse_events_hub_time_idx on public.pulse_events (hub_id, occurred_at desc);
create index pulse_events_restaurant_idx on public.pulse_events (restaurant_id);

-- ---------------------------------------------------------------------------
-- Access control
-- ---------------------------------------------------------------------------

revoke all on table public.pools, public.pool_members, public.pool_requests, public.pulse_events
  from anon, authenticated;

alter table public.pools enable row level security;
alter table public.pool_members enable row level security;
alter table public.pool_requests enable row level security;
alter table public.pulse_events enable row level security;

-- Aggregate pool summaries are campus-visible to signed-in students. This
-- grant also lets Realtime deliver change notifications for this table.
grant select on table public.pools to authenticated;
create policy "Signed-in students read pool summaries" on public.pools
  for select to authenticated using (true);

grant select on table public.pool_members to authenticated;
create policy "Students read own memberships" on public.pool_members
  for select to authenticated using ((select auth.uid()) = user_id);

grant select on table public.pulse_events to authenticated;
create policy "Signed-in students read aggregate pulse" on public.pulse_events
  for select to authenticated using (participants >= 3);

-- pool_requests: no grants. Only the definer functions below touch it.

-- Realtime invalidation: pool rows carry no identities. Clients refetch
-- through the authorized API after a change notification.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.pools;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Private helpers (schema not exposed through the Data API)
-- ---------------------------------------------------------------------------

create function quad_private.iso(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Serializes every membership and cart write for one student at one hub.
create function quad_private.lock_user_hub(p_user uuid, p_hub_id text)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('quad:user-hub:' || p_user::text || ':' || p_hub_id, 0))
$$;

create function quad_private.record_pulse(p_hub_id text, p_restaurant_id text, p_participants integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Small groups could identify individual students, so they are not reported.
  if p_participants >= 3 then
    insert into public.pulse_events (hub_id, restaurant_id, participants)
      values (p_hub_id, p_restaurant_id, p_participants);
  end if;
end;
$$;

-- Applies the deadline to one pool: two or more members lock, fewer expire.
create function quad_private.settle_pool(p_pool_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pool public.pools%rowtype;
  v_status text;
begin
  select * into v_pool from public.pools p where p.id = p_pool_id for update;
  if not found or v_pool.status <> 'OPEN' or v_pool.closes_at > now() then
    return;
  end if;

  v_status := case when v_pool.participants >= 2 then 'LOCKED' else 'EXPIRED' end;
  update public.pools p
    set status = v_status, version = p.version + 1, updated_at = now()
    where p.id = p_pool_id;
  update public.pool_members m set holds_hub = false where m.pool_id = p_pool_id and m.holds_hub;
  if v_status = 'LOCKED' then
    perform quad_private.record_pulse(v_pool.hub_id, v_pool.restaurant_id, v_pool.participants);
  end if;
end;
$$;

create function quad_private.settle_due_pools(p_hub_id text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in
    select p.id from public.pools p
    where p.hub_id = p_hub_id and p.status = 'OPEN' and p.closes_at <= now()
    order by p.id
  loop
    perform quad_private.settle_pool(v_id);
  end loop;
end;
$$;

-- Viewer-specific summary. canJoin is consumed by the API and not returned.
create function quad_private.pool_json(p_pool_id uuid, p_user uuid)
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

create function quad_private.pool_response(p_pool_id uuid, p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'pool', quad_private.pool_json(p_pool_id, p_user),
    'serverTime', quad_private.iso(now())
  )
$$;

-- ---------------------------------------------------------------------------
-- Public functions (callable by signed-in students only)
-- ---------------------------------------------------------------------------

create function public.create_pool(
  p_restaurant_id text,
  p_hub_id text,
  p_capacity integer,
  p_duration_minutes integer,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_request public.pool_requests%rowtype;
  v_cart_restaurant text;
  v_pool_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to start a pool.' using errcode = 'QA401';
  end if;
  if p_request_id is null or p_restaurant_id is null or p_hub_id is null
     or p_capacity is null or p_capacity not between 2 and 8
     or p_duration_minutes is null or p_duration_minutes not in (5, 10, 15) then
    raise exception 'Invalid pool.' using errcode = 'QA400';
  end if;
  if not exists (select 1 from public.campus_hubs h where h.id = p_hub_id) then
    raise exception 'Unknown hub.' using errcode = 'QA404';
  end if;

  perform quad_private.lock_user_hub(v_user, p_hub_id);

  -- Deduplicate before any other check so a retry returns the original result.
  select * into v_request from public.pool_requests r
    where r.user_id = v_user and r.request_id = p_request_id;
  if found then
    if v_request.action <> 'create' then
      raise exception 'Request ID already used for another action.' using errcode = 'QA433';
    end if;
    return quad_private.pool_response(v_request.pool_id, v_user);
  end if;

  if not exists (select 1 from public.restaurants r where r.id = p_restaurant_id) then
    raise exception 'Unknown restaurant.' using errcode = 'QA406';
  end if;
  if not exists (
    select 1 from public.restaurant_hubs rh
    where rh.restaurant_id = p_restaurant_id and rh.hub_id = p_hub_id
  ) then
    raise exception 'Restaurant does not serve this hub.' using errcode = 'QA423';
  end if;

  perform quad_private.settle_due_pools(p_hub_id);

  if exists (
    select 1 from public.pool_members m
    where m.user_id = v_user and m.hub_id = p_hub_id and m.holds_hub
  ) then
    raise exception 'Already in an open pool at this hub.' using errcode = 'QA432';
  end if;

  select c.restaurant_id into v_cart_restaurant
    from public.carts c where c.user_id = v_user and c.hub_id = p_hub_id;
  if v_cart_restaurant is not null and v_cart_restaurant <> p_restaurant_id then
    raise exception 'Cart holds another restaurant.' using errcode = 'QA425';
  end if;

  insert into public.pools (restaurant_id, hub_id, capacity, participants, closes_at)
    values (p_restaurant_id, p_hub_id, p_capacity, 1, now() + make_interval(mins => p_duration_minutes))
    returning id into v_pool_id;
  insert into public.pool_members (pool_id, user_id, hub_id, status, holds_hub)
    values (v_pool_id, v_user, p_hub_id, 'ACTIVE', true);
  insert into public.pool_requests (user_id, request_id, action, pool_id)
    values (v_user, p_request_id, 'create', v_pool_id);

  return quad_private.pool_response(v_pool_id, v_user);
end;
$$;

create function public.join_pool(p_pool_id uuid, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_hub text;
  v_request public.pool_requests%rowtype;
  v_pool public.pools%rowtype;
  v_cart_restaurant text;
begin
  if v_user is null then
    raise exception 'Sign in to join a pool.' using errcode = 'QA401';
  end if;
  if p_pool_id is null or p_request_id is null or p_version is null or p_version < 1 then
    raise exception 'Invalid pool change.' using errcode = 'QA400';
  end if;

  select p.hub_id into v_hub from public.pools p where p.id = p_pool_id;
  if not found then
    raise exception 'Unknown pool.' using errcode = 'QA405';
  end if;

  perform quad_private.lock_user_hub(v_user, v_hub);

  select * into v_request from public.pool_requests r
    where r.user_id = v_user and r.request_id = p_request_id;
  if found then
    if v_request.action <> 'join' or v_request.pool_id <> p_pool_id then
      raise exception 'Request ID already used for another action.' using errcode = 'QA433';
    end if;
    return quad_private.pool_response(p_pool_id, v_user);
  end if;

  perform quad_private.settle_due_pools(v_hub);
  select * into v_pool from public.pools p where p.id = p_pool_id for update;

  if v_pool.status <> 'OPEN' then
    raise exception 'Pool is closed.' using errcode = 'QA431';
  end if;

  -- Already a member: nothing to change.
  if exists (
    select 1 from public.pool_members m
    where m.pool_id = p_pool_id and m.user_id = v_user and m.status = 'ACTIVE'
  ) then
    insert into public.pool_requests (user_id, request_id, action, pool_id)
      values (v_user, p_request_id, 'join', p_pool_id);
    return quad_private.pool_response(p_pool_id, v_user);
  end if;

  if v_pool.participants >= v_pool.capacity then
    raise exception 'Pool is full.' using errcode = 'QA430';
  end if;
  if v_pool.version <> p_version then
    raise exception 'Pool changed. Refresh and try again.' using errcode = 'QA409';
  end if;
  if exists (
    select 1 from public.pool_members m
    where m.user_id = v_user and m.hub_id = v_hub and m.holds_hub
  ) then
    raise exception 'Already in an open pool at this hub.' using errcode = 'QA432';
  end if;

  select c.restaurant_id into v_cart_restaurant
    from public.carts c where c.user_id = v_user and c.hub_id = v_hub;
  if v_cart_restaurant is not null and v_cart_restaurant <> v_pool.restaurant_id then
    raise exception 'Cart holds another restaurant.' using errcode = 'QA425';
  end if;

  insert into public.pool_members (pool_id, user_id, hub_id, status, holds_hub)
    values (p_pool_id, v_user, v_hub, 'ACTIVE', true)
    on conflict (pool_id, user_id) do update
      set status = 'ACTIVE', holds_hub = true, joined_at = now(), left_at = null;
  update public.pools p
    set participants = p.participants + 1, version = p.version + 1, updated_at = now()
    where p.id = p_pool_id;
  perform quad_private.record_pulse(v_hub, v_pool.restaurant_id, v_pool.participants + 1);
  insert into public.pool_requests (user_id, request_id, action, pool_id)
    values (v_user, p_request_id, 'join', p_pool_id);

  return quad_private.pool_response(p_pool_id, v_user);
end;
$$;

create function public.leave_pool(p_pool_id uuid, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_hub text;
  v_request public.pool_requests%rowtype;
  v_pool public.pools%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to leave a pool.' using errcode = 'QA401';
  end if;
  if p_pool_id is null or p_request_id is null or p_version is null or p_version < 1 then
    raise exception 'Invalid pool change.' using errcode = 'QA400';
  end if;

  select p.hub_id into v_hub from public.pools p where p.id = p_pool_id;
  if not found then
    raise exception 'Unknown pool.' using errcode = 'QA405';
  end if;

  perform quad_private.lock_user_hub(v_user, v_hub);

  select * into v_request from public.pool_requests r
    where r.user_id = v_user and r.request_id = p_request_id;
  if found then
    if v_request.action <> 'leave' or v_request.pool_id <> p_pool_id then
      raise exception 'Request ID already used for another action.' using errcode = 'QA433';
    end if;
    return quad_private.pool_response(p_pool_id, v_user);
  end if;

  perform quad_private.settle_due_pools(v_hub);
  select * into v_pool from public.pools p where p.id = p_pool_id for update;

  -- Locked membership is final for this round; ended pools cannot change.
  if v_pool.status <> 'OPEN' then
    raise exception 'Pool is closed.' using errcode = 'QA431';
  end if;

  -- Not a member: nothing to change.
  if not exists (
    select 1 from public.pool_members m
    where m.pool_id = p_pool_id and m.user_id = v_user and m.status = 'ACTIVE'
  ) then
    insert into public.pool_requests (user_id, request_id, action, pool_id)
      values (v_user, p_request_id, 'leave', p_pool_id);
    return quad_private.pool_response(p_pool_id, v_user);
  end if;

  if v_pool.version <> p_version then
    raise exception 'Pool changed. Refresh and try again.' using errcode = 'QA409';
  end if;

  -- Leaving never touches the student's private cart.
  update public.pool_members m
    set status = 'LEFT', holds_hub = false, left_at = now()
    where m.pool_id = p_pool_id and m.user_id = v_user;
  update public.pools p
    set participants = p.participants - 1,
        status = case when p.participants - 1 = 0 then 'CANCELLED' else p.status end,
        version = p.version + 1,
        updated_at = now()
    where p.id = p_pool_id;
  insert into public.pool_requests (user_id, request_id, action, pool_id)
    values (v_user, p_request_id, 'leave', p_pool_id);

  return quad_private.pool_response(p_pool_id, v_user);
end;
$$;

-- Open pools at a hub plus the viewer's own pools that ended in the last two hours.
create function public.list_pools(p_hub_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see pools.' using errcode = 'QA401';
  end if;
  if p_hub_id is null or not exists (select 1 from public.campus_hubs h where h.id = p_hub_id) then
    raise exception 'Unknown hub.' using errcode = 'QA404';
  end if;

  perform quad_private.settle_due_pools(p_hub_id);

  return jsonb_build_object(
    'pools', coalesce((
      select jsonb_agg(quad_private.pool_json(p.id, v_user)
               order by (p.status = 'OPEN') desc, p.closes_at, p.id)
      from public.pools p
      where p.hub_id = p_hub_id
        and (
          p.status = 'OPEN'
          or (
            p.updated_at > now() - interval '2 hours'
            and exists (
              select 1 from public.pool_members m
              where m.pool_id = p.id and m.user_id = v_user and m.status = 'ACTIVE'
            )
          )
        )
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

create function public.get_pool(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see pools.' using errcode = 'QA401';
  end if;
  if p_pool_id is null or not exists (select 1 from public.pools p where p.id = p_pool_id) then
    raise exception 'Unknown pool.' using errcode = 'QA405';
  end if;
  perform quad_private.settle_pool(p_pool_id);
  return quad_private.pool_response(p_pool_id, v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cart replacement now respects pool membership
--
-- Same contract as Round 2, plus: while the student is in an OPEN pool at the
-- hub, a non-empty cart must be from the pool's restaurant (QA425). The
-- advisory lock serializes this check with join and create.
-- ---------------------------------------------------------------------------

create or replace function public.replace_cart(
  p_hub_id text,
  p_expected_version integer,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_cart_id uuid;
  v_current_version integer;
  v_new_version integer;
  v_restaurant text;
  v_item_restaurant text;
  v_item_available boolean;
  v_pool_restaurant text;
  v_elem jsonb;
  v_quantity numeric;
  v_item_id text;
  v_ids text[] := '{}';
  v_quantities integer[] := '{}';
begin
  if v_user is null then
    raise exception 'Sign in to save a cart.' using errcode = 'QA401';
  end if;

  if p_hub_id is null or p_expected_version is null or p_expected_version < 0
     or p_expected_version >= 2147483647
     or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) > 30 then
    raise exception 'Invalid cart update.' using errcode = 'QA400';
  end if;

  if not exists (select 1 from public.campus_hubs h where h.id = p_hub_id) then
    raise exception 'Unknown hub.' using errcode = 'QA404';
  end if;

  for v_elem in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_elem) <> 'object'
       or jsonb_typeof(v_elem -> 'itemId') is distinct from 'string'
       or jsonb_typeof(v_elem -> 'quantity') is distinct from 'number'
       or exists (
         select 1 from jsonb_object_keys(v_elem) k where k not in ('itemId', 'quantity')
       ) then
      raise exception 'Invalid cart line.' using errcode = 'QA400';
    end if;

    v_quantity := (v_elem ->> 'quantity')::numeric;
    if v_quantity <> trunc(v_quantity) or v_quantity < 1 or v_quantity > 20 then
      raise exception 'Invalid quantity.' using errcode = 'QA400';
    end if;

    v_item_id := v_elem ->> 'itemId';
    if v_item_id = any (v_ids) then
      raise exception 'Duplicate cart line.' using errcode = 'QA400';
    end if;

    select m.restaurant_id, m.available
      into v_item_restaurant, v_item_available
      from public.menu_items m
      where m.id = v_item_id
      for share;
    if not found then
      raise exception 'Unknown item.' using errcode = 'QA421';
    end if;

    if not exists (
      select 1 from public.restaurant_hubs rh
      where rh.restaurant_id = v_item_restaurant and rh.hub_id = p_hub_id
    ) then
      raise exception 'Restaurant does not serve this hub.' using errcode = 'QA423';
    end if;

    if not v_item_available then
      raise exception 'Item unavailable.' using errcode = 'QA422';
    end if;

    if v_restaurant is not null and v_restaurant <> v_item_restaurant then
      raise exception 'A cart can hold items from one restaurant.' using errcode = 'QA424';
    end if;

    v_restaurant := v_item_restaurant;
    v_ids := v_ids || v_item_id;
    v_quantities := v_quantities || v_quantity::integer;
  end loop;

  -- Serialize with join_pool and create_pool for this student and hub.
  perform quad_private.lock_user_hub(v_user, p_hub_id);
  perform quad_private.settle_due_pools(p_hub_id);

  select p.restaurant_id into v_pool_restaurant
    from public.pool_members m
    join public.pools p on p.id = m.pool_id
    where m.user_id = v_user and m.hub_id = p_hub_id and m.holds_hub;
  if v_pool_restaurant is not null and v_restaurant is not null
     and v_restaurant <> v_pool_restaurant then
    raise exception 'Your pool is with another restaurant. Leave it first.' using errcode = 'QA425';
  end if;

  insert into public.carts (user_id, hub_id)
    values (v_user, p_hub_id)
    on conflict (user_id, hub_id) do nothing;

  select c.id, c.version
    into v_cart_id, v_current_version
    from public.carts c
    where c.user_id = v_user and c.hub_id = p_hub_id
    for update;

  if v_current_version <> p_expected_version then
    raise exception 'Cart changed elsewhere. Refresh and try again.' using errcode = 'QA409';
  end if;

  delete from public.cart_items ci where ci.cart_id = v_cart_id;

  insert into public.cart_items (cart_id, item_id, quantity)
    select v_cart_id, line.item_id, line.quantity
    from unnest(v_ids, v_quantities) as line (item_id, quantity);

  update public.carts c
    set restaurant_id = v_restaurant,
        version = c.version + 1,
        updated_at = now()
    where c.id = v_cart_id
    returning c.version into v_new_version;

  return jsonb_build_object('version', v_new_version, 'restaurantId', v_restaurant);
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema quad_private from public, anon, authenticated;

revoke execute on function
  public.create_pool(text, text, integer, integer, uuid),
  public.join_pool(uuid, integer, uuid),
  public.leave_pool(uuid, integer, uuid),
  public.list_pools(text),
  public.get_pool(uuid)
from public, anon;

grant execute on function
  public.create_pool(text, text, integer, integer, uuid),
  public.join_pool(uuid, integer, uuid),
  public.leave_pool(uuid, integer, uuid),
  public.list_pools(text),
  public.get_pool(uuid)
to authenticated;
