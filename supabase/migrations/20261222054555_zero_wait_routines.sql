-- Zero-Wait scheduled pickup (issue #8), Routine Pools (issue #9) and the
-- simulated in-app notification inbox.
--
-- Capacity is simulated: restaurant_capacity gives each restaurant's service
-- hours and preparation capacity per window, delivery_capacity gives each
-- hub's rider capacity per window. Windows are materialized per restaurant,
-- hub and campus-local date on first read. A window's capacity is the smaller
-- of the two. Reservations lock the window row, so the last seat cannot be
-- sold twice. Times are stored as timestamptz; campus dates and times use
-- Asia/Kolkata explicitly.
--
-- A reservation is a student's explicit, simulated pre-paid order for one
-- window. Nothing here moves a student to another window or hub without their
-- acceptance: delays create a proposal that holds capacity in the new window
-- until the student accepts or declines. Routines never create reservations,
-- orders or payments; they only drive opt-in reminders.
--
-- Pickup codes are derived with an HMAC keyed by a Vault secret, so they are
-- never stored. The staff verification flow is in the next migration.
--
-- Lock order: service windows by id ascending, then the reservation row.
--
-- New errors:
--   QA451 slot_full (outcome)    QA452 slot_expired (outcome)  QA453 already_reserved
--   QA454 restaurant_unavailable QA455 unknown_reservation     QA456 not_cancellable
--   QA457 no_proposed_change     QA460 unknown_routine         QA461 routine_limit
--   QA462 invalid_schedule       QA490 unknown_notification

-- ---------------------------------------------------------------------------
-- Campus time
-- ---------------------------------------------------------------------------

create function quad_private.campus_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- The instant of a campus-local date and minute of day.
create function quad_private.campus_instant(p_date date, p_minute integer)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (p_date + make_interval(mins => p_minute)) at time zone 'Asia/Kolkata'
$$;

create function quad_private.campus_hhmm(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(p_at at time zone 'Asia/Kolkata', 'HH24:MI')
$$;

-- ---------------------------------------------------------------------------
-- Pickup code derivation (shared with the staff flow)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'quad_pickup_code_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'quad_pickup_code_key',
      'HMAC key that derives Swiggy Quad pickup codes. Rotating it changes every unused code.'
    );
  end if;
end;
$$;

-- Six digits from HMAC-SHA256(key, bag key || epoch). Bumping the epoch issues a new code.
create function quad_private.pickup_code(p_bag_key text, p_epoch integer)
returns text
language sql
stable
set search_path = ''
as $$
  select lpad(
    mod(
      ('x' || substr(encode(extensions.hmac(
        p_bag_key || ':' || p_epoch::text,
        (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'quad_pickup_code_key'),
        'sha256'
      ), 'hex'), 1, 12))::bit(48)::bigint,
      1000000
    )::text,
    6, '0'
  )
$$;

-- ---------------------------------------------------------------------------
-- Capacity configuration (simulated)
-- ---------------------------------------------------------------------------

create table public.restaurant_capacity (
  restaurant_id public.public_id primary key references public.restaurants (id) on delete cascade,
  -- Service hours as campus-local minutes of the day.
  first_minute integer not null check (first_minute between 0 and 1439),
  last_minute integer not null check (last_minute between 1 and 1440),
  slot_minutes integer not null default 15 check (slot_minutes in (10, 15, 20, 30)),
  prep_per_slot integer not null check (prep_per_slot between 0 and 200),
  simulated boolean not null default true,
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  check (first_minute + slot_minutes <= last_minute)
);

create table public.delivery_capacity (
  hub_id public.public_id primary key references public.campus_hubs (id) on delete cascade,
  riders_per_slot integer not null check (riders_per_slot between 0 and 200),
  simulated boolean not null default true,
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table public.service_windows (
  id uuid primary key default gen_random_uuid(),
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  restaurant_id public.public_id not null,
  hub_id public.public_id not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  prep_capacity integer not null check (prep_capacity between 0 and 200),
  rider_capacity integer not null check (rider_capacity between 0 and 200),
  reserved integer not null default 0 check (reserved >= 0),
  status text not null default 'open' check (status in ('open', 'paused')),
  delay_minutes integer not null default 0 check (delay_minutes between 0 and 120),
  delay_reason text check (length(delay_reason) <= 160),
  vendor_status text not null default 'new' check (vendor_status in ('new', 'accepted', 'preparing', 'ready_for_dispatch')),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, hub_id, starts_at),
  check (starts_at < ends_at),
  foreign key (restaurant_id, hub_id) references public.restaurant_hubs (restaurant_id, hub_id) on delete cascade
);

create index service_windows_hub_starts_idx on public.service_windows (hub_id, starts_at);
create index service_windows_campus_starts_idx on public.service_windows (campus_id, starts_at);

-- ---------------------------------------------------------------------------
-- Reservations
-- ---------------------------------------------------------------------------

create table public.scheduled_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  campus_id public.public_id not null references public.campuses (id),
  restaurant_id public.public_id not null references public.restaurants (id),
  hub_id public.public_id not null references public.campus_hubs (id),
  window_id uuid not null references public.service_windows (id),
  -- Snapshot of {itemId, quantity, name, pricePaise, packagingPaise, taxPaise} taken at reservation.
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  subtotal_paise bigint not null check (subtotal_paise >= 0),
  packaging_paise bigint not null check (packaging_paise >= 0),
  tax_paise bigint not null check (tax_paise >= 0),
  delivery_paise bigint not null check (delivery_paise >= 0),
  total_paise bigint not null check (total_paise >= 0),
  refunded_paise bigint not null default 0 check (refunded_paise >= 0),
  payment_reference text not null,
  proposed_window_id uuid references public.service_windows (id),
  proposed_reason text check (length(proposed_reason) <= 200),
  code_epoch integer not null default 0 check (code_epoch >= 0),
  code_issued_at timestamptz,
  staff_failed_attempts integer not null default 0 check (staff_failed_attempts between 0 and 3),
  verified_at timestamptz,
  collected_at timestamptz,
  cancelled_at timestamptz,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (refunded_paise <= total_paise),
  check (proposed_window_id is null or proposed_window_id <> window_id),
  check (not (cancelled_at is not null and collected_at is not null))
);

create index scheduled_reservations_user_idx on public.scheduled_reservations (user_id, created_at desc);
create index scheduled_reservations_window_idx on public.scheduled_reservations (window_id);
create index scheduled_reservations_proposed_idx on public.scheduled_reservations (proposed_window_id);
create index scheduled_reservations_hub_idx on public.scheduled_reservations (hub_id);

-- Append-only lifecycle history, without amounts or codes.
create table public.reservation_events (
  id bigint generated always as identity primary key,
  reservation_id uuid not null references public.scheduled_reservations (id) on delete cascade,
  event text not null check (event in (
    'reserved', 'cancelled', 'delayed', 'proposed', 'accepted', 'declined', 'verified', 'collected',
    'recovered', 'item_removed'
  )),
  actor text not null check (actor in ('student', 'staff', 'vendor', 'admin', 'system')),
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);

create index reservation_events_reservation_idx on public.reservation_events (reservation_id, at);

-- ---------------------------------------------------------------------------
-- Notifications (simulated, in-app only)
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('routine_reminder', 'reservation_delay', 'reservation_change')),
  title text not null check (length(title) <= 120),
  body text not null check (length(body) <= 400),
  href text not null check (href ~ '^/[A-Za-z0-9/_?=&.-]*$'),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- Idempotent: the dedupe key makes repeated processing a no-op.
create function quad_private.notify(
  p_user uuid, p_kind text, p_title text, p_body text, p_href text, p_dedupe text
)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body, href, dedupe_key)
  values (p_user, p_kind, p_title, p_body, p_href, p_dedupe)
  on conflict (user_id, dedupe_key) do nothing
$$;

-- ---------------------------------------------------------------------------
-- Windows and slots
-- ---------------------------------------------------------------------------

create function quad_private.ensure_windows(p_restaurant text, p_hub text, p_date date)
returns void
language sql
set search_path = ''
as $$
  insert into public.service_windows (
    campus_id, restaurant_id, hub_id, starts_at, ends_at, prep_capacity, rider_capacity
  )
  select r.campus_id, rc.restaurant_id, rh.hub_id,
         quad_private.campus_instant(p_date, m),
         quad_private.campus_instant(p_date, m + rc.slot_minutes),
         rc.prep_per_slot, dc.riders_per_slot
  from public.restaurant_capacity rc
  join public.restaurants r on r.id = rc.restaurant_id
  join public.restaurant_hubs rh on rh.restaurant_id = rc.restaurant_id and rh.hub_id = p_hub
  join public.delivery_capacity dc on dc.hub_id = rh.hub_id
  cross join generate_series(rc.first_minute, rc.last_minute - rc.slot_minutes, rc.slot_minutes) as m
  where rc.restaurant_id = p_restaurant
  on conflict (restaurant_id, hub_id, starts_at) do nothing
$$;

create function quad_private.window_capacity(p_window public.service_windows)
returns integer
language sql
immutable
set search_path = ''
as $$
  select least(p_window.prep_capacity, p_window.rider_capacity)
$$;

-- Reservations close 20 minutes before a window starts.
create function quad_private.window_closed(p_window public.service_windows, p_at timestamptz)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_at >= p_window.starts_at - interval '20 minutes'
$$;

create function quad_private.slot_json(p_window public.service_windows)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_window.id,
    'startsAt', quad_private.iso(p_window.starts_at),
    'endsAt', quad_private.iso(p_window.ends_at),
    'capacity', quad_private.window_capacity(p_window),
    'remaining', greatest(quad_private.window_capacity(p_window) - p_window.reserved, 0),
    'status', case
      when quad_private.window_closed(p_window, now()) then 'expired'
      when p_window.status = 'paused' or p_window.reserved >= quad_private.window_capacity(p_window) then 'full'
      when quad_private.window_capacity(p_window) - p_window.reserved
           <= greatest(1, quad_private.window_capacity(p_window) / 4) then 'limited'
      else 'open'
    end,
    'estimatedArrival', jsonb_build_object(
      'from', quad_private.iso(p_window.starts_at + make_interval(mins => p_window.delay_minutes)),
      'to', quad_private.iso(p_window.ends_at + make_interval(mins => p_window.delay_minutes))
    ),
    'simulated', true
  )
$$;

-- True when a student could reserve this window now.
create function quad_private.window_bookable(p_window public.service_windows)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not quad_private.window_closed(p_window, now())
     and p_window.status = 'open'
     and p_window.delay_minutes = 0
     and p_window.reserved < quad_private.window_capacity(p_window)
$$;

-- Up to three later bookable windows for the same restaurant and hub.
create function quad_private.alternatives(p_window public.service_windows)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(quad_private.slot_json(w) order by w.starts_at), '[]'::jsonb)
  from (
    select * from public.service_windows w
    where w.restaurant_id = p_window.restaurant_id and w.hub_id = p_window.hub_id
      and w.starts_at > p_window.starts_at and quad_private.window_bookable(w)
    order by w.starts_at
    limit 3
  ) w
$$;

-- Checks the campus flag, hub and restaurant before any Zero-Wait action.
create function quad_private.assert_zero_wait(p_user uuid, p_hub text, p_restaurant text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hub public.campus_hubs%rowtype;
  v_restaurant public.restaurants%rowtype;
begin
  if p_user is null then
    raise exception 'Sign in to schedule a pickup.' using errcode = 'QA401';
  end if;
  select * into v_hub from public.campus_hubs h where h.id = p_hub;
  if not found then
    raise exception 'That hub does not exist.' using errcode = 'QA404';
  end if;
  select * into v_restaurant from public.restaurants r where r.id = p_restaurant;
  if not found then
    raise exception 'That restaurant does not exist.' using errcode = 'QA450';
  end if;
  if not exists (select 1 from public.restaurant_hubs rh where rh.restaurant_id = p_restaurant and rh.hub_id = p_hub) then
    raise exception 'That restaurant does not deliver to this hub.' using errcode = 'QA423';
  end if;
  if not quad_private.flag_on(v_hub.campus_id, 'zero_wait', p_user) then
    raise exception 'Scheduled pickup is not available on this campus yet.' using errcode = 'QA454';
  end if;
  if v_hub.status <> 'open' or v_restaurant.status <> 'live' then
    raise exception 'This restaurant or hub is not taking scheduled orders right now.' using errcode = 'QA454';
  end if;
  return v_hub.campus_id;
end;
$$;

create function public.list_slots(p_hub_id text, p_restaurant_id text, p_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_today date := quad_private.campus_today();
begin
  perform quad_private.assert_zero_wait(v_user, p_hub_id, p_restaurant_id);
  if p_date is null or p_date < v_today or p_date > v_today + 6 then
    raise exception 'Choose a date in the next seven days.' using errcode = 'QA400';
  end if;
  perform quad_private.ensure_windows(p_restaurant_id, p_hub_id, p_date);
  return jsonb_build_object(
    'slots', coalesce((
      select jsonb_agg(quad_private.slot_json(w) order by w.starts_at)
      from public.service_windows w
      where w.restaurant_id = p_restaurant_id and w.hub_id = p_hub_id
        and w.starts_at >= quad_private.campus_instant(p_date, 0)
        and w.starts_at < quad_private.campus_instant(p_date + 1, 0)
        and w.ends_at > now()
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Reservation views
-- ---------------------------------------------------------------------------

create function quad_private.reservation_status(p_reservation public.scheduled_reservations, p_window public.service_windows)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_reservation.cancelled_at is not null then 'cancelled'
    when p_reservation.collected_at is not null then 'collected'
    when now() >= p_window.starts_at + make_interval(mins => p_window.delay_minutes) then 'ready'
    when p_window.delay_minutes > 0 then 'delayed'
    when now() >= p_window.starts_at - make_interval(mins => coalesce(
      (select r.prep_minutes from public.restaurants r where r.id = p_reservation.restaurant_id), 15)) then 'preparing'
    else 'reserved'
  end
$$;

create function quad_private.reservation_json(p_id uuid, p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'status', quad_private.reservation_status(r, w),
    'slot', quad_private.slot_json(w),
    'hub', jsonb_build_object('id', h.id, 'name', h.name, 'location', h.location, 'access', h.access),
    'restaurant', jsonb_build_object('id', x.id, 'name', x.name),
    'lines', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'itemId', l ->> 'itemId', 'quantity', (l ->> 'quantity')::int,
        'name', l ->> 'name', 'pricePaise', (l ->> 'pricePaise')::int
      )), '[]'::jsonb)
      from jsonb_array_elements(r.lines) l
    ),
    'totals', jsonb_build_object(
      'participants', 1,
      'subtotalPaise', r.subtotal_paise,
      'packagingPaise', r.packaging_paise,
      'taxPaise', r.tax_paise,
      'discountPaise', 0,
      'deliveryFeePaise', r.delivery_paise,
      'totalPaise', r.total_paise
    ),
    'refundedPaise', r.refunded_paise,
    'delay', case when w.delay_minutes > 0 and r.cancelled_at is null and r.collected_at is null then jsonb_build_object(
      'minutes', w.delay_minutes,
      'reason', coalesce(w.delay_reason, 'The kitchen is running late.'),
      'revisedArrival', jsonb_build_object(
        'from', quad_private.iso(w.starts_at + make_interval(mins => w.delay_minutes)),
        'to', quad_private.iso(w.ends_at + make_interval(mins => w.delay_minutes))
      )
    ) end,
    'proposedChange', case when p.id is not null then jsonb_build_object(
      'slot', quad_private.slot_json(p), 'reason', coalesce(r.proposed_reason, 'Your window is delayed.')
    ) end,
    'pickupCode', case
      when r.user_id = p_user and r.cancelled_at is null and r.collected_at is null
           and quad_private.reservation_status(r, w) = 'ready'
      then quad_private.pickup_code('reservation:' || r.id::text, r.code_epoch)
    end,
    'createdAt', quad_private.iso(r.created_at),
    'cancelledAt', quad_private.iso(r.cancelled_at),
    'version', r.version,
    'simulated', true
  )
  from public.scheduled_reservations r
  join public.service_windows w on w.id = r.window_id
  join public.campus_hubs h on h.id = r.hub_id
  join public.restaurants x on x.id = r.restaurant_id
  left join public.service_windows p on p.id = r.proposed_window_id
  where r.id = p_id and r.user_id = p_user
$$;

create function quad_private.reservation_response(p_id uuid, p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('reservation', quad_private.reservation_json(p_id, p_user), 'serverTime', quad_private.iso(now()))
$$;

create function quad_private.reservation_event(p_reservation uuid, p_event text, p_actor text, p_detail jsonb default '{}')
returns void
language sql
set search_path = ''
as $$
  insert into public.reservation_events (reservation_id, event, actor, detail) values (p_reservation, p_event, p_actor, p_detail)
$$;

-- Adds or removes one reservation from a window's count.
create function quad_private.adjust_window(p_window uuid, p_delta integer)
returns void
language sql
set search_path = ''
as $$
  update public.service_windows w
    set reserved = greatest(w.reserved + p_delta, 0), version = w.version + 1, updated_at = now()
    where w.id = p_window
$$;

-- ---------------------------------------------------------------------------
-- Reservation mutations
-- ---------------------------------------------------------------------------

create function public.reserve_window(
  p_window_id uuid, p_hub_id text, p_restaurant_id text, p_lines jsonb, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campus text;
  v_target text;
  v_window public.service_windows%rowtype;
  v_lines jsonb;
  v_count integer;
  v_id uuid;
  v_subtotal bigint;
  v_packaging bigint;
  v_tax bigint;
begin
  v_campus := quad_private.assert_zero_wait(v_user, p_hub_id, p_restaurant_id);
  v_target := quad_private.request_target(v_user, p_request_id, 'reserve');
  if v_target is not null then
    return quad_private.reservation_response(v_target::uuid, v_user);
  end if;

  select * into v_window from public.service_windows w where w.id = p_window_id for update;
  if not found or v_window.hub_id <> p_hub_id or v_window.restaurant_id <> p_restaurant_id then
    raise exception 'That pickup window does not exist.' using errcode = 'QA400';
  end if;
  if quad_private.window_closed(v_window, now()) then
    return jsonb_build_object('outcome', 'slot_expired', 'alternatives', quad_private.alternatives(v_window),
                              'serverTime', quad_private.iso(now()));
  end if;
  if not quad_private.window_bookable(v_window) then
    return jsonb_build_object('outcome', 'slot_full', 'alternatives', quad_private.alternatives(v_window),
                              'serverTime', quad_private.iso(now()));
  end if;

  if exists (
    select 1 from public.scheduled_reservations r
    where r.user_id = v_user and r.window_id = p_window_id and r.cancelled_at is null
  ) then
    raise exception 'You already reserved this window.' using errcode = 'QA453';
  end if;
  select count(*) into v_count
    from public.scheduled_reservations r
    join public.service_windows w on w.id = r.window_id
    where r.user_id = v_user and r.cancelled_at is null and r.collected_at is null
      and w.ends_at + interval '12 hours' > now();
  if v_count >= 3 then
    raise exception 'You already have three upcoming reservations.' using errcode = 'QA453';
  end if;

  -- Validate lines and snapshot catalog prices. Prices never come from the client.
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 10 then
    raise exception 'Add between one and ten dishes.' using errcode = 'QA400';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where jsonb_typeof(l) <> 'object' or (l - 'itemId' - 'quantity') <> '{}'::jsonb
      or jsonb_typeof(l -> 'itemId') <> 'string' or jsonb_typeof(l -> 'quantity') <> 'number'
      or (l ->> 'quantity')::numeric not in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
  ) or (select count(distinct l ->> 'itemId') from jsonb_array_elements(p_lines) l) <> jsonb_array_length(p_lines) then
    raise exception 'That order is not valid.' using errcode = 'QA400';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    left join public.menu_items m on m.id = l ->> 'itemId' and m.restaurant_id = p_restaurant_id
    where m.id is null
  ) then
    raise exception 'One of these items is no longer on the menu.' using errcode = 'QA421';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    join public.menu_items m on m.id = l ->> 'itemId'
    where not m.available
  ) then
    raise exception 'One of these items is unavailable right now.' using errcode = 'QA422';
  end if;

  select jsonb_agg(jsonb_build_object(
           'itemId', m.id, 'quantity', (l ->> 'quantity')::int, 'name', m.name,
           'pricePaise', m.price_paise, 'packagingPaise', m.packaging_paise, 'taxPaise', m.tax_paise
         ) order by m.sort_order, m.id),
         sum(m.price_paise::bigint * (l ->> 'quantity')::int),
         sum(m.packaging_paise::bigint * (l ->> 'quantity')::int),
         sum(m.tax_paise::bigint * (l ->> 'quantity')::int)
    into v_lines, v_subtotal, v_packaging, v_tax
    from jsonb_array_elements(p_lines) l
    join public.menu_items m on m.id = l ->> 'itemId';

  insert into public.scheduled_reservations (
    user_id, campus_id, restaurant_id, hub_id, window_id, lines,
    subtotal_paise, packaging_paise, tax_paise, delivery_paise, total_paise, payment_reference
  ) values (
    v_user, v_campus, p_restaurant_id, p_hub_id, p_window_id, v_lines,
    v_subtotal, v_packaging, v_tax, quad_private.delivery_fee_per_student(1),
    v_subtotal + v_packaging + v_tax + quad_private.delivery_fee_per_student(1),
    'SIM-ZW-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ) returning id into v_id;

  perform quad_private.adjust_window(p_window_id, 1);
  perform quad_private.reservation_event(v_id, 'reserved', 'student');
  perform quad_private.mark_ops_request(v_user, p_request_id, 'reserve', v_id::text);
  return quad_private.reservation_response(v_id, v_user);
end;
$$;

create function public.list_reservations()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see reservations.' using errcode = 'QA401';
  end if;
  return jsonb_build_object(
    'reservations', coalesce((
      select jsonb_agg(quad_private.reservation_json(x.id, v_user) order by x.active desc, x.sort_at)
      from (
        select r.id,
               (r.cancelled_at is null and r.collected_at is null) as active,
               case when r.cancelled_at is null and r.collected_at is null
                    then extract(epoch from w.starts_at) else -extract(epoch from w.starts_at) end as sort_at
        from public.scheduled_reservations r
        join public.service_windows w on w.id = r.window_id
        where r.user_id = v_user and w.ends_at > now() - interval '7 days'
        order by r.created_at desc
        limit 50
      ) x
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

create function public.get_reservation(p_reservation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see reservations.' using errcode = 'QA401';
  end if;
  if not exists (select 1 from public.scheduled_reservations r where r.id = p_reservation_id and r.user_id = v_user) then
    raise exception 'That reservation does not exist.' using errcode = 'QA455';
  end if;
  return quad_private.reservation_response(p_reservation_id, v_user);
end;
$$;

-- Locks the reservation's windows (id order) and then the reservation row.
create function quad_private.enter_reservation(p_reservation_id uuid, p_user uuid)
returns public.scheduled_reservations
language plpgsql
set search_path = ''
as $$
declare
  v_row public.scheduled_reservations%rowtype;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_row from public.scheduled_reservations r where r.id = p_reservation_id and r.user_id = p_user;
  if not found then
    raise exception 'That reservation does not exist.' using errcode = 'QA455';
  end if;
  perform 1 from public.service_windows w
    where w.id in (v_row.window_id, v_row.proposed_window_id) order by w.id for update;
  select * into v_row from public.scheduled_reservations r where r.id = p_reservation_id for update;
  return v_row;
end;
$$;

create function public.cancel_reservation(p_reservation_id uuid, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.scheduled_reservations%rowtype;
  v_window public.service_windows%rowtype;
begin
  v_row := quad_private.enter_reservation(p_reservation_id, v_user);
  if quad_private.seen_ops_request(v_user, p_request_id, 'reservation_cancel', p_reservation_id::text) then
    return quad_private.reservation_response(p_reservation_id, v_user);
  end if;
  if v_row.version <> p_version then
    raise exception 'This reservation changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  select * into v_window from public.service_windows w where w.id = v_row.window_id;
  if quad_private.reservation_status(v_row, v_window) not in ('reserved', 'delayed') then
    raise exception 'This reservation can no longer be cancelled.' using errcode = 'QA456';
  end if;

  perform quad_private.adjust_window(v_row.window_id, -1);
  if v_row.proposed_window_id is not null then
    perform quad_private.adjust_window(v_row.proposed_window_id, -1);
  end if;
  update public.scheduled_reservations r
    set cancelled_at = now(), proposed_window_id = null, proposed_reason = null,
        refunded_paise = r.total_paise, version = r.version + 1, updated_at = now()
    where r.id = p_reservation_id;
  perform quad_private.reservation_event(p_reservation_id, 'cancelled', 'student');
  perform quad_private.mark_ops_request(v_user, p_request_id, 'reservation_cancel', p_reservation_id::text);
  return quad_private.reservation_response(p_reservation_id, v_user);
end;
$$;

-- Accepting moves the reservation into the held window. Declining releases
-- both windows and cancels with a full simulated refund.
create function public.respond_reservation(p_reservation_id uuid, p_accept boolean, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.scheduled_reservations%rowtype;
begin
  v_row := quad_private.enter_reservation(p_reservation_id, v_user);
  if quad_private.seen_ops_request(v_user, p_request_id, 'reservation_respond', p_reservation_id::text) then
    return quad_private.reservation_response(p_reservation_id, v_user);
  end if;
  if v_row.version <> p_version then
    raise exception 'This reservation changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if v_row.proposed_window_id is null or v_row.cancelled_at is not null or v_row.collected_at is not null then
    raise exception 'There is no change to respond to.' using errcode = 'QA457';
  end if;
  if p_accept is null then
    raise exception 'Accept or decline the change.' using errcode = 'QA400';
  end if;

  perform quad_private.adjust_window(v_row.window_id, -1);
  if p_accept then
    update public.scheduled_reservations r
      set window_id = r.proposed_window_id, proposed_window_id = null, proposed_reason = null,
          version = r.version + 1, updated_at = now()
      where r.id = p_reservation_id;
    perform quad_private.reservation_event(p_reservation_id, 'accepted', 'student');
  else
    perform quad_private.adjust_window(v_row.proposed_window_id, -1);
    update public.scheduled_reservations r
      set cancelled_at = now(), proposed_window_id = null, proposed_reason = null,
          refunded_paise = r.total_paise, version = r.version + 1, updated_at = now()
      where r.id = p_reservation_id;
    perform quad_private.reservation_event(p_reservation_id, 'declined', 'student');
  end if;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'reservation_respond', p_reservation_id::text);
  return quad_private.reservation_response(p_reservation_id, v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Delays (admin of the campus or vendor of the restaurant)
-- ---------------------------------------------------------------------------

create function quad_private.capacity_row(p_window_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', w.id,
    'version', w.version,
    'updatedAt', quad_private.iso(w.updated_at),
    'hubName', h.name,
    'restaurantName', x.name,
    'window', quad_private.campus_hhmm(w.starts_at) || '–' || quad_private.campus_hhmm(w.ends_at),
    'startsAt', quad_private.iso(w.starts_at),
    'status', case
      when w.status = 'paused' then 'paused'
      when w.delay_minutes > 0 then 'delayed'
      when w.reserved >= quad_private.window_capacity(w) then 'full'
      else 'open'
    end,
    'prepCapacity', w.prep_capacity,
    'riderCapacity', w.rider_capacity,
    'reserved', w.reserved,
    'delayMinutes', w.delay_minutes
  )
  from public.service_windows w
  join public.campus_hubs h on h.id = w.hub_id
  join public.restaurants x on x.id = w.restaurant_id
  where w.id = p_window_id
$$;

create function public.delay_window(
  p_window_id uuid, p_minutes integer, p_reason text, p_version integer, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_window public.service_windows%rowtype;
  v_before jsonb;
  v_reservation record;
  v_alt public.service_windows%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_window from public.service_windows w where w.id = p_window_id for update;
  if not found then
    raise exception 'That window does not exist.' using errcode = 'QA450';
  end if;
  if not quad_private.can_vend(v_user, v_window.restaurant_id) then
    raise exception 'You do not have access to this.' using errcode = 'QA403';
  end if;
  if quad_private.seen_ops_request(v_user, p_request_id, 'window_delay', p_window_id::text) then
    return quad_private.capacity_row(p_window_id);
  end if;
  if v_window.version <> p_version then
    raise exception 'This window changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if p_minutes is null or p_minutes not between 0 and 120 or length(v_reason) not between 3 and 160 then
    raise exception 'Give a delay between 0 and 120 minutes and a short reason.' using errcode = 'QA400';
  end if;

  v_before := quad_private.capacity_row(p_window_id);
  update public.service_windows w
    set delay_minutes = p_minutes, delay_reason = case when p_minutes = 0 then null else v_reason end,
        version = w.version + 1, updated_at = now()
    where w.id = p_window_id
    returning * into v_window;

  if p_minutes > 0 then
    for v_reservation in
      select r.id, r.user_id, r.proposed_window_id from public.scheduled_reservations r
      where r.window_id = p_window_id and r.cancelled_at is null and r.collected_at is null
      order by r.id
      for update
    loop
      perform quad_private.notify(
        v_reservation.user_id, 'reservation_delay', 'Your pickup is running late',
        'The kitchen expects to be about ' || p_minutes || ' minutes late. Open your reservation to see the new estimate.',
        '/zero-wait?reservation=' || v_reservation.id::text,
        'delay:' || v_reservation.id::text || ':' || v_window.version::text
      );
      perform quad_private.reservation_event(v_reservation.id, 'delayed', quad_private.actor_label(v_user, v_window.campus_id) ,
        jsonb_build_object('minutes', p_minutes));

      -- When the delay runs past the window, hold a seat in the next open
      -- window and ask the student. Nothing moves without their answer.
      if v_window.starts_at + make_interval(mins => p_minutes) >= v_window.ends_at
         and v_reservation.proposed_window_id is null then
        select * into v_alt from public.service_windows w
          where w.restaurant_id = v_window.restaurant_id and w.hub_id = v_window.hub_id
            and w.starts_at >= v_window.ends_at and quad_private.window_bookable(w)
          order by w.starts_at
          limit 1
          for update skip locked;
        if found then
          perform quad_private.adjust_window(v_alt.id, 1);
          update public.scheduled_reservations r
            set proposed_window_id = v_alt.id,
                proposed_reason = 'Your window is delayed by ' || p_minutes || ' minutes. We held a seat at '
                  || quad_private.campus_hhmm(v_alt.starts_at) || ' instead.',
                version = r.version + 1, updated_at = now()
            where r.id = v_reservation.id;
          perform quad_private.notify(
            v_reservation.user_id, 'reservation_change', 'Choose a new pickup time',
            'We held a seat at ' || quad_private.campus_hhmm(v_alt.starts_at)
              || '. Accept it, or decline for a full refund.',
            '/zero-wait?reservation=' || v_reservation.id::text,
            'change:' || v_reservation.id::text || ':' || v_alt.id::text
          );
          perform quad_private.reservation_event(v_reservation.id, 'proposed', 'system',
            jsonb_build_object('windowId', v_alt.id));
        end if;
      end if;
    end loop;
  end if;

  perform quad_private.audit(v_user, v_window.campus_id, 'capacity', p_window_id::text, 'delay',
    v_before, quad_private.capacity_row(p_window_id));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'window_delay', p_window_id::text);
  return quad_private.capacity_row(p_window_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Routines
-- ---------------------------------------------------------------------------

create table public.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  campus_id public.public_id not null references public.campuses (id),
  name text not null check (length(btrim(name)) between 1 and 40),
  preset text not null check (preset in ('morning_chai', 'lunch_break', 'post_gym', 'evening_snacks', 'midnight_hunger', 'custom')),
  weekdays smallint[] not null check (
    cardinality(weekdays) between 1 and 7 and weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
  ),
  local_time time not null,
  restaurant_id public.public_id not null,
  hub_id public.public_id not null,
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  reminders_enabled boolean not null default false,
  reminder_minutes integer not null default 15 check (reminder_minutes in (10, 15, 30, 60)),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (restaurant_id, hub_id) references public.restaurant_hubs (restaurant_id, hub_id)
);

create index routines_user_idx on public.routines (user_id) where status <> 'cancelled';
create index routines_reminders_idx on public.routines (status) where reminders_enabled;

create table public.routine_skips (
  routine_id uuid not null references public.routines (id) on delete cascade,
  local_date date not null,
  primary key (routine_id, local_date)
);

-- Next occurrences, deterministic for a given routine and time.
create function quad_private.routine_upcoming(p_routine public.routines, p_count integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when p_routine.status <> 'active' then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
      'date', to_char(o.day, 'YYYY-MM-DD'),
      'startsAt', quad_private.iso(o.at),
      'skipped', exists (select 1 from public.routine_skips s where s.routine_id = p_routine.id and s.local_date = o.day)
    ) order by o.day)
    from (
      select d::date as day, (d::date + p_routine.local_time) at time zone 'Asia/Kolkata' as at
      from generate_series(quad_private.campus_today(), quad_private.campus_today() + 21, interval '1 day') d
      where extract(dow from d)::smallint = any (p_routine.weekdays)
        and (d::date + p_routine.local_time) at time zone 'Asia/Kolkata' > now()
      order by d
      limit p_count
    ) o
  ), '[]'::jsonb) end
$$;

create function quad_private.routine_json(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'name', r.name,
    'preset', r.preset,
    'weekdays', (select jsonb_agg(d order by d) from unnest(r.weekdays) d),
    'time', to_char(r.local_time, 'HH24:MI'),
    'timezone', 'Asia/Kolkata',
    'restaurantId', r.restaurant_id,
    'hubId', r.hub_id,
    'status', r.status,
    'reminders', jsonb_build_object('enabled', r.reminders_enabled, 'minutesBefore', r.reminder_minutes),
    'upcoming', quad_private.routine_upcoming(r, 5),
    'version', r.version
  )
  from public.routines r
  where r.id = p_id
$$;

create function quad_private.parse_weekdays(p_value jsonb)
returns smallint[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_days smallint[];
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) not between 1 and 7
     or exists (select 1 from jsonb_array_elements(p_value) e where jsonb_typeof(e) <> 'number' or e::text !~ '^[0-6]$') then
    raise exception 'Choose at least one weekday.' using errcode = 'QA462';
  end if;
  select array_agg(distinct e::text::smallint order by e::text::smallint) into v_days from jsonb_array_elements(p_value) e;
  if cardinality(v_days) <> jsonb_array_length(p_value) then
    raise exception 'Each weekday may appear once.' using errcode = 'QA462';
  end if;
  return v_days;
end;
$$;

create function quad_private.parse_local_time(p_value text)
returns time
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or p_value !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Use a time like 13:05.' using errcode = 'QA462';
  end if;
  return p_value::time;
end;
$$;

create function quad_private.assert_routine_target(p_user uuid, p_restaurant text, p_hub text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_campus text;
begin
  select h.campus_id into v_campus from public.campus_hubs h where h.id = p_hub;
  if v_campus is null then
    raise exception 'That hub does not exist.' using errcode = 'QA404';
  end if;
  if not exists (select 1 from public.restaurants r where r.id = p_restaurant) then
    raise exception 'That restaurant does not exist.' using errcode = 'QA450';
  end if;
  if not exists (select 1 from public.restaurant_hubs rh where rh.restaurant_id = p_restaurant and rh.hub_id = p_hub) then
    raise exception 'That restaurant does not deliver to this hub.' using errcode = 'QA423';
  end if;
  if not quad_private.flag_on(v_campus, 'routines', p_user) then
    raise exception 'Routines are not available on this campus yet.' using errcode = 'QA403';
  end if;
  return v_campus;
end;
$$;

create function public.list_routines()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see routines.' using errcode = 'QA401';
  end if;
  return jsonb_build_object(
    'routines', coalesce((
      select jsonb_agg(quad_private.routine_json(r.id) order by r.created_at, r.id)
      from public.routines r where r.user_id = v_user and r.status <> 'cancelled'
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

create function public.create_routine(
  p_name text, p_preset text, p_weekdays jsonb, p_time text, p_restaurant_id text, p_hub_id text,
  p_reminders jsonb, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_target text;
  v_campus text;
  v_id uuid;
  v_enabled boolean := coalesce((p_reminders ->> 'enabled')::boolean, false);
  v_minutes integer := coalesce((p_reminders ->> 'minutesBefore')::integer, 15);
begin
  if v_user is null then
    raise exception 'Sign in to create a routine.' using errcode = 'QA401';
  end if;
  v_target := quad_private.request_target(v_user, p_request_id, 'routine_create');
  if v_target is not null then
    return quad_private.routine_json(v_target::uuid);
  end if;
  v_campus := quad_private.assert_routine_target(v_user, p_restaurant_id, p_hub_id);
  perform pg_advisory_xact_lock(hashtextextended('routines:' || v_user::text, 0));
  if (select count(*) from public.routines r where r.user_id = v_user and r.status <> 'cancelled') >= 10 then
    raise exception 'You can keep up to ten routines.' using errcode = 'QA461';
  end if;
  if v_minutes not in (10, 15, 30, 60) then
    raise exception 'Choose a reminder time of 10, 15, 30 or 60 minutes.' using errcode = 'QA462';
  end if;

  insert into public.routines (
    user_id, campus_id, name, preset, weekdays, local_time, restaurant_id, hub_id, reminders_enabled, reminder_minutes
  ) values (
    v_user, v_campus, btrim(p_name), p_preset, quad_private.parse_weekdays(p_weekdays),
    quad_private.parse_local_time(p_time), p_restaurant_id, p_hub_id, v_enabled, v_minutes
  ) returning id into v_id;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'routine_create', v_id::text);
  return quad_private.routine_json(v_id);
end;
$$;

create function quad_private.enter_routine(p_routine_id uuid, p_user uuid)
returns public.routines
language plpgsql
set search_path = ''
as $$
declare
  v_row public.routines%rowtype;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_row from public.routines r
    where r.id = p_routine_id and r.user_id = p_user and r.status <> 'cancelled' for update;
  if not found then
    raise exception 'That routine does not exist.' using errcode = 'QA460';
  end if;
  return v_row;
end;
$$;

-- p_patch holds only the fields being changed, already validated by the API.
create function public.update_routine(p_routine_id uuid, p_patch jsonb, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.routines%rowtype;
  v_restaurant text;
  v_hub text;
begin
  v_row := quad_private.enter_routine(p_routine_id, v_user);
  if quad_private.seen_ops_request(v_user, p_request_id, 'routine_update', p_routine_id::text) then
    return quad_private.routine_json(p_routine_id);
  end if;
  if v_row.version <> p_version then
    raise exception 'This routine changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or (p_patch - 'name' - 'weekdays' - 'time' - 'restaurantId' - 'hubId' - 'status' - 'reminders') <> '{}'::jsonb then
    raise exception 'That change is not valid.' using errcode = 'QA400';
  end if;
  if p_patch ? 'status' and p_patch ->> 'status' not in ('active', 'paused') then
    raise exception 'That change is not valid.' using errcode = 'QA400';
  end if;
  if p_patch ? 'reminders' and (
    jsonb_typeof(p_patch -> 'reminders' -> 'enabled') <> 'boolean'
    or (p_patch -> 'reminders' ->> 'minutesBefore') is null
    or (p_patch -> 'reminders' ->> 'minutesBefore') not in ('10', '15', '30', '60')
  ) then
    raise exception 'Choose a reminder time of 10, 15, 30 or 60 minutes.' using errcode = 'QA462';
  end if;

  v_restaurant := coalesce(p_patch ->> 'restaurantId', v_row.restaurant_id);
  v_hub := coalesce(p_patch ->> 'hubId', v_row.hub_id);
  if v_restaurant <> v_row.restaurant_id or v_hub <> v_row.hub_id then
    perform quad_private.assert_routine_target(v_user, v_restaurant, v_hub);
  end if;

  update public.routines r set
    name = case when p_patch ? 'name' then btrim(p_patch ->> 'name') else r.name end,
    weekdays = case when p_patch ? 'weekdays' then quad_private.parse_weekdays(p_patch -> 'weekdays') else r.weekdays end,
    local_time = case when p_patch ? 'time' then quad_private.parse_local_time(p_patch ->> 'time') else r.local_time end,
    restaurant_id = v_restaurant,
    hub_id = v_hub,
    status = coalesce(p_patch ->> 'status', r.status),
    reminders_enabled = coalesce((p_patch -> 'reminders' ->> 'enabled')::boolean, r.reminders_enabled),
    reminder_minutes = coalesce((p_patch -> 'reminders' ->> 'minutesBefore')::integer, r.reminder_minutes),
    version = r.version + 1,
    updated_at = now()
  where r.id = p_routine_id;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'routine_update', p_routine_id::text);
  return quad_private.routine_json(p_routine_id);
end;
$$;

-- Cancelling is final and idempotent. Pending reminders stop because only
-- active routines are processed.
create function public.cancel_routine(p_routine_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if not exists (select 1 from public.routines r where r.id = p_routine_id and r.user_id = v_user) then
    raise exception 'That routine does not exist.' using errcode = 'QA460';
  end if;
  update public.routines r set status = 'cancelled', version = r.version + 1, updated_at = now()
    where r.id = p_routine_id and r.user_id = v_user and r.status <> 'cancelled';
end;
$$;

create function public.skip_routine(p_routine_id uuid, p_date date, p_skip boolean, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.routines%rowtype;
begin
  v_row := quad_private.enter_routine(p_routine_id, v_user);
  if quad_private.seen_ops_request(v_user, p_request_id, 'routine_skip', p_routine_id::text) then
    return quad_private.routine_json(p_routine_id);
  end if;
  if v_row.version <> p_version then
    raise exception 'This routine changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if p_date is null or p_date < quad_private.campus_today() or p_date > quad_private.campus_today() + 21
     or not (extract(dow from p_date)::smallint = any (v_row.weekdays))
     or (p_date + v_row.local_time) at time zone 'Asia/Kolkata' <= now() then
    raise exception 'Choose one of the upcoming dates for this routine.' using errcode = 'QA462';
  end if;
  if coalesce(p_skip, true) then
    insert into public.routine_skips (routine_id, local_date) values (p_routine_id, p_date) on conflict do nothing;
  else
    delete from public.routine_skips s where s.routine_id = p_routine_id and s.local_date = p_date;
  end if;
  update public.routines r set version = r.version + 1, updated_at = now() where r.id = p_routine_id;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'routine_skip', p_routine_id::text);
  return quad_private.routine_json(p_routine_id);
end;
$$;

-- Creates reminders that are due now. A reminder fires once per occurrence
-- (dedupe key), never for skipped, paused or cancelled routines, and never
-- after the occurrence has started. It never creates an order or payment.
create function quad_private.process_reminders(p_user uuid default null)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  with due as (
    select r.id, r.user_id, r.name, r.hub_id, d.day, (d.day + r.local_time) at time zone 'Asia/Kolkata' as at
    from public.routines r
    cross join lateral (
      select (quad_private.campus_today() + o)::date as day from generate_series(0, 1) o
    ) d
    where r.status = 'active' and r.reminders_enabled
      and (p_user is null or r.user_id = p_user)
      and extract(dow from d.day)::smallint = any (r.weekdays)
      and not exists (select 1 from public.routine_skips s where s.routine_id = r.id and s.local_date = d.day)
  ), inserted as (
    insert into public.notifications (user_id, kind, title, body, href, dedupe_key)
    select due.user_id, 'routine_reminder', due.name || ' is coming up',
           'Your routine starts at ' || quad_private.campus_hhmm(due.at)
             || '. Nothing is ordered until you choose a window and confirm.',
           '/zero-wait?routine=' || due.id::text,
           'routine:' || due.id::text || ':' || to_char(due.day, 'YYYY-MM-DD')
    from due
    join public.routines r on r.id = due.id
    where now() >= due.at - make_interval(mins => r.reminder_minutes) and now() < due.at
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_count from inserted;
  return v_count;
end;
$$;

create function public.list_notifications()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see notifications.' using errcode = 'QA401';
  end if;
  -- Fallback when no background worker runs: process this student's reminders now.
  perform quad_private.process_reminders(v_user);
  return jsonb_build_object(
    'notifications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'href', n.href,
        'createdAt', quad_private.iso(n.created_at), 'readAt', quad_private.iso(n.read_at)
      ) order by n.created_at desc, n.id)
      from (select * from public.notifications n where n.user_id = v_user order by n.created_at desc limit 50) n
    ), '[]'::jsonb),
    'unread', (select count(*) from public.notifications n where n.user_id = v_user and n.read_at is null),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

create function public.read_notification(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if not exists (select 1 from public.notifications n where n.id = p_notification_id and n.user_id = v_user) then
    raise exception 'That notification does not exist.' using errcode = 'QA490';
  end if;
  update public.notifications n set read_at = coalesce(n.read_at, now())
    where n.id = p_notification_id and n.user_id = v_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

alter table public.restaurant_capacity enable row level security;
alter table public.delivery_capacity enable row level security;
alter table public.service_windows enable row level security;
alter table public.scheduled_reservations enable row level security;
alter table public.reservation_events enable row level security;
alter table public.notifications enable row level security;
alter table public.routines enable row level security;
alter table public.routine_skips enable row level security;

revoke all on table
  public.restaurant_capacity, public.delivery_capacity, public.service_windows, public.scheduled_reservations,
  public.reservation_events, public.notifications, public.routines, public.routine_skips
from anon, authenticated;

revoke execute on all functions in schema quad_private from public, anon, authenticated;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'list_slots(text, text, date)',
    'reserve_window(uuid, text, text, jsonb, uuid)',
    'list_reservations()',
    'get_reservation(uuid)',
    'cancel_reservation(uuid, integer, uuid)',
    'respond_reservation(uuid, boolean, integer, uuid)',
    'delay_window(uuid, integer, text, integer, uuid)',
    'list_routines()',
    'create_routine(text, text, jsonb, text, text, text, jsonb, uuid)',
    'update_routine(uuid, jsonb, integer, uuid)',
    'cancel_routine(uuid)',
    'skip_routine(uuid, date, boolean, integer, uuid)',
    'list_notifications()',
    'read_notification(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', v_fn);
    execute format('grant execute on function public.%s to authenticated', v_fn);
  end loop;
end;
$$;
