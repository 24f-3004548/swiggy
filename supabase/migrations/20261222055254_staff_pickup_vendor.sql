-- Hub staff pickup verification (issue #14) and vendor operations (issue #15).
--
-- Pickup codes stop being stored: order_bags.pickup_code is dropped and every
-- code is derived from quad_private.pickup_code (HMAC with a Vault key) from
-- the bag key and an epoch. Recovery bumps the epoch, which issues a new code
-- and invalidates the old one. Codes are valid for 12 hours from arrival (or
-- from recovery). Codes appear only in the owning student's order or
-- reservation; never in staff, vendor, analytics, audit or realtime payloads.
--
-- Staff verify a code the student shows them (3 attempts per bag, then a
-- staff recovery with a reason), then mark the bag collected. Verification
-- outcomes are returned rather than raised so attempt counts persist. The
-- student-side demo handoff (order_collect) keeps working and is disabled per
-- campus by the `staff_pickup` flag.
--
-- Vendors see consolidated batches (pool orders and Zero-Wait windows) for
-- their restaurants: item quantities only. Marking an item unavailable after
-- payment records a simulated refund per affected student; amounts only ever
-- decrease. Before payment, the existing checkout re-quote path applies.
--
-- New errors:
--   QA480 unknown_bag   QA481 not_verified   QA482 already_collected
--   QA485 unknown_batch QA486 invalid_transition

-- ---------------------------------------------------------------------------
-- Bags: derived codes, staff attempts and verification
-- ---------------------------------------------------------------------------

alter table public.order_bags
  add column code_epoch integer not null default 0 check (code_epoch >= 0),
  add column code_issued_at timestamptz,
  add column staff_failed_attempts integer not null default 0 check (staff_failed_attempts between 0 and 3),
  add column verified_at timestamptz,
  add column version integer not null default 1 check (version > 0);

-- Existing plaintext codes are retired; derived codes replace them.
alter table public.order_bags drop column pickup_code;

alter table public.orders
  add column vendor_status text not null default 'new'
    check (vendor_status in ('new', 'accepted', 'preparing', 'ready_for_dispatch')),
  add column vendor_version integer not null default 1 check (vendor_version > 0);

-- Simulated refunds for items removed after payment (see vendor_mark_unavailable).
create table public.order_adjustments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  participant_id uuid not null references public.checkout_participants (id) on delete cascade,
  item_id public.public_id not null references public.menu_items (id),
  item_name text not null,
  refund_paise bigint not null check (refund_paise >= 0),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  unique (order_id, participant_id, item_id)
);

create index order_adjustments_participant_idx on public.order_adjustments (participant_id);

create function quad_private.bag_code(p_bag public.order_bags)
returns text
language sql
stable
set search_path = ''
as $$
  select quad_private.pickup_code('bag:' || p_bag.participant_id::text, p_bag.code_epoch)
$$;

-- Order view: the code is derived for the owner only (order_json is always
-- called for the caller's own bag).
create or replace function quad_private.order_json(p_order_id uuid, p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'poolId', o.pool_id,
    'restaurantId', c.restaurant_id,
    'hubId', c.hub_id,
    'hub', jsonb_build_object('name', h.name, 'location', h.location, 'access', h.access),
    'status', quad_private.order_status(o, now()),
    'createdAt', quad_private.iso(o.created_at),
    'updatedAt', quad_private.iso(greatest(o.updated_at, least(now(), o.arrive_at))),
    'timeline', jsonb_build_array(
      jsonb_build_object('status', 'CONFIRMED', 'at', quad_private.iso(o.created_at)),
      jsonb_build_object('status', 'PREPARING', 'at', quad_private.iso(o.preparing_at)),
      jsonb_build_object('status', 'OUT_FOR_DELIVERY', 'at', quad_private.iso(o.dispatch_at)),
      jsonb_build_object('status', 'AT_HUB', 'at', quad_private.iso(o.arrive_at)),
      jsonb_build_object('status', 'COMPLETED', 'at', quad_private.iso(o.completed_at))
    ),
    'participants', (select count(*) from public.order_bags x where x.order_id = o.id),
    'collectedBags', (select count(*) from public.order_bags x where x.order_id = o.id and x.collected_at is not null),
    'quoteVersion', o.quote_version,
    'splitMode', o.split_mode,
    'myShare', quad_private.share_json(o.pool_id, o.quote_version, b.participant_id),
    'paymentReference', b.payment_reference,
    'bagTag', b.bag_tag,
    'pickupCode', case when b.collected_at is null then quad_private.bag_code(b) end,
    'collectedAt', quad_private.iso(b.collected_at),
    'pickupAttemptsRemaining', 5 - b.failed_attempts,
    'pickupAssistance', b.assistance,
    'alternateHubId', b.alternate_hub_id,
    'assistanceEditable', now() < o.dispatch_at,
    'estimatedArrival', quad_private.iso(o.arrive_at),
    'adjustments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'itemId', a.item_id, 'name', a.item_name, 'refundPaise', a.refund_paise,
        'createdAt', quad_private.iso(a.created_at), 'acknowledged', a.acknowledged_at is not null
      ) order by a.created_at, a.item_id)
      from public.order_adjustments a where a.order_id = o.id and a.participant_id = b.participant_id
    ), '[]'::jsonb),
    'refundedPaise', coalesce((
      select sum(a.refund_paise) from public.order_adjustments a
      where a.order_id = o.id and a.participant_id = b.participant_id
    ), 0)
  )
  from public.orders o
  join public.order_bags b on b.order_id = o.id and b.user_id = p_user
  join public.checkouts c on c.pool_id = o.pool_id
  join public.campus_hubs h on h.id = coalesce(b.alternate_hub_id, c.hub_id)
  where o.id = p_order_id
$$;

-- Bags are issued without a stored code.
create or replace function quad_private.place_order(p_pool_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_checkout public.checkouts%rowtype;
  v_order_id uuid;
  v_mode text;
begin
  select * into v_checkout from public.checkouts c where c.pool_id = p_pool_id;
  select q.split_mode into v_mode from public.checkout_quotes q
    where q.pool_id = p_pool_id and q.quote_version = v_checkout.quote_version;

  insert into public.orders (pool_id, quote_version, split_mode, preparing_at, dispatch_at, arrive_at)
    values (p_pool_id, v_checkout.quote_version, v_mode,
            now() + interval '1 minute', now() + interval '3 minutes', now() + interval '6 minutes')
    returning id into v_order_id;

  insert into public.order_bags (order_id, participant_id, user_id, bag_tag, total_paise, payment_reference)
  select v_order_id, cp.id, cp.user_id,
    'Q-' || (10 + row_number() over (order by extensions.gen_random_bytes(4))),
    s.total_paise, pay.reference
  from public.checkout_participants cp
  join public.checkout_shares s
    on s.participant_id = cp.id and s.pool_id = p_pool_id and s.quote_version = v_checkout.quote_version
  join public.checkout_payments pay
    on pay.participant_id = cp.id and pay.quote_version = v_checkout.quote_version and pay.status = 'SUCCEEDED'
  where cp.pool_id = p_pool_id and cp.state = 'PAID';

  update public.checkouts c
    set status = 'CONFIRMED', version = c.version + 1, change_reason = null, updated_at = now()
    where c.pool_id = p_pool_id;

  update public.carts c
    set restaurant_id = null, version = c.version + 1, updated_at = now()
    from public.checkout_participants cp
    where cp.pool_id = p_pool_id and cp.state = 'PAID'
      and c.user_id = cp.user_id and c.hub_id = v_checkout.hub_id
      and c.version = cp.cart_version_at_lock;
  delete from public.cart_items ci
    using public.carts c, public.checkout_participants cp
    where ci.cart_id = c.id and cp.pool_id = p_pool_id and cp.state = 'PAID'
      and c.user_id = cp.user_id and c.hub_id = v_checkout.hub_id
      and c.restaurant_id is null and c.version = cp.cart_version_at_lock + 1;
end;
$$;

-- Completes the order once every bag is collected.
create function quad_private.complete_if_collected(p_order_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.orders o
    set updated_at = now(),
        completed_at = case when not exists (
          select 1 from public.order_bags x where x.order_id = p_order_id and x.collected_at is null
        ) then coalesce(o.completed_at, now()) end
    where o.id = p_order_id
$$;

-- Labelled demo handoff: the student types their own code. Disabled where the
-- campus requires staff verification.
create or replace function public.order_collect(p_order_id uuid, p_code text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_bag public.order_bags%rowtype;
  v_order public.orders%rowtype;
  v_campus text;
begin
  v_bag := quad_private.enter_order(p_order_id, v_user);
  select * into v_order from public.orders o where o.id = p_order_id;
  if quad_private.seen_request(v_user, p_request_id, 'collect', v_order.pool_id) then
    return quad_private.order_response(p_order_id, v_user);
  end if;
  if v_bag.collected_at is not null then
    perform quad_private.remember_request(v_user, p_request_id, 'collect', v_order.pool_id);
    return quad_private.order_response(p_order_id, v_user);
  end if;
  select h.campus_id into v_campus from public.checkouts c join public.campus_hubs h on h.id = c.hub_id
    where c.pool_id = v_order.pool_id;
  if quad_private.flag_on(v_campus, 'staff_pickup', v_user) then
    raise exception 'Show your pickup code to hub staff to collect.' using errcode = 'QA403';
  end if;
  if now() < v_order.arrive_at then
    raise exception 'Your bag has not reached the hub yet.' using errcode = 'QA439';
  end if;
  if v_bag.failed_attempts >= 5 then
    raise exception 'Too many wrong codes. Ask hub staff for help.' using errcode = 'QA438';
  end if;
  if p_code is null or p_code !~ '^[0-9]{6}$' or p_code <> quad_private.bag_code(v_bag) then
    update public.order_bags b set failed_attempts = b.failed_attempts + 1, version = b.version + 1
      where b.order_id = p_order_id and b.participant_id = v_bag.participant_id;
    return quad_private.order_response(p_order_id, v_user, 'invalid_code');
  end if;

  update public.order_bags b set collected_at = now(), version = b.version + 1
    where b.order_id = p_order_id and b.participant_id = v_bag.participant_id;
  perform quad_private.complete_if_collected(p_order_id);
  perform quad_private.remember_request(v_user, p_request_id, 'collect', v_order.pool_id);
  return quad_private.order_response(p_order_id, v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Post-payment item removal (simulated refunds)
-- ---------------------------------------------------------------------------



alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('routine_reminder', 'reservation_delay', 'reservation_change', 'order_adjustment'));

create function public.acknowledge_order_adjustments(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_bag public.order_bags%rowtype := quad_private.enter_order(p_order_id, v_user);
begin
  update public.order_adjustments a set acknowledged_at = now()
    where a.order_id = p_order_id and a.participant_id = v_bag.participant_id and a.acknowledged_at is null;
  return quad_private.order_response(p_order_id, v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff queue
-- ---------------------------------------------------------------------------

create function quad_private.ops_hhmm(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select quad_private.campus_hhmm(p_at)
$$;

-- A pool bag as staff see it: no code, no identity, no amounts.
create function quad_private.staff_pool_bag(p_bag public.order_bags)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_bag.participant_id,
    'orderRef', p_bag.bag_tag,
    'restaurant', x.name,
    'status', case
      when p_bag.collected_at is not null then 'collected'
      when p_bag.staff_failed_attempts >= 3 then 'locked'
      when now() >= o.arrive_at then 'ready'
      else 'incoming'
    end,
    'attemptsLeft', 3 - p_bag.staff_failed_attempts,
    'verified', p_bag.verified_at is not null and p_bag.collected_at is null,
    'alternateFrom', case when p_bag.alternate_hub_id is not null then home.name end,
    'assistance', case p_bag.assistance when 'STEP_FREE' then 'step_free' when 'STAFF_HANDOFF' then 'staff_handoff' end,
    'itemCount', coalesce((
      select sum(l.quantity) from public.checkout_lines l
      where l.pool_id = o.pool_id and l.owner_id = p_bag.participant_id
        and not exists (select 1 from public.order_adjustments a
                        where a.order_id = o.id and a.participant_id = p_bag.participant_id and a.item_id = l.item_id)
    ), 0),
    'eta', case when now() < o.arrive_at then quad_private.ops_hhmm(o.arrive_at) end,
    'kind', 'pool',
    'version', p_bag.version
  )
  from public.orders o
  join public.checkouts c on c.pool_id = o.pool_id
  join public.restaurants x on x.id = c.restaurant_id
  join public.campus_hubs home on home.id = c.hub_id
  where o.id = p_bag.order_id
$$;

create function quad_private.staff_reservation_bag(p_reservation public.scheduled_reservations)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_reservation.id,
    'orderRef', 'Z-' || upper(substr(replace(p_reservation.id::text, '-', ''), 1, 4)),
    'restaurant', x.name,
    'status', case
      when p_reservation.collected_at is not null then 'collected'
      when p_reservation.staff_failed_attempts >= 3 then 'locked'
      when now() >= w.starts_at + make_interval(mins => w.delay_minutes) then 'ready'
      else 'incoming'
    end,
    'attemptsLeft', 3 - p_reservation.staff_failed_attempts,
    'verified', p_reservation.verified_at is not null and p_reservation.collected_at is null,
    'itemCount', (
      select coalesce(sum((l ->> 'quantity')::int), 0) from jsonb_array_elements(p_reservation.lines) l
      where not coalesce((l ->> 'removed')::boolean, false)
    ),
    'eta', case when now() < w.starts_at + make_interval(mins => w.delay_minutes)
                then quad_private.ops_hhmm(w.starts_at + make_interval(mins => w.delay_minutes)) end,
    'kind', 'reservation',
    'version', p_reservation.version
  )
  from public.service_windows w
  join public.restaurants x on x.id = p_reservation.restaurant_id
  where w.id = p_reservation.window_id
$$;

create function public.staff_hubs()
returns jsonb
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
  if not exists (select 1 from public.campus_hubs h where quad_private.can_staff_hub(v_user, h.id)) then
    raise exception 'Hub staff only.' using errcode = 'QA403';
  end if;
  return jsonb_build_object('hubs', coalesce((
    select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'campusName', c.name) order by h.sort_order, h.id)
    from public.campus_hubs h join public.campuses c on c.id = h.campus_id
    where quad_private.can_staff_hub(v_user, h.id)
  ), '[]'::jsonb));
end;
$$;

create function public.staff_bags(p_hub_id text)
returns jsonb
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
  if not quad_private.can_staff_hub(v_user, p_hub_id) then
    raise exception 'Hub staff only.' using errcode = 'QA403';
  end if;
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(x.bag order by x.sort_at, x.bag ->> 'id')
      from (
        select quad_private.staff_pool_bag(b) as bag, o.arrive_at as sort_at
        from public.order_bags b
        join public.orders o on o.id = b.order_id
        join public.checkouts c on c.pool_id = o.pool_id
        where coalesce(b.alternate_hub_id, c.hub_id) = p_hub_id
          and o.created_at > now() - interval '24 hours'
          and (b.collected_at is null or b.collected_at > now() - interval '6 hours')
        union all
        select quad_private.staff_reservation_bag(r), w.starts_at
        from public.scheduled_reservations r
        join public.service_windows w on w.id = r.window_id
        where r.hub_id = p_hub_id and r.cancelled_at is null
          and w.starts_at between now() - interval '12 hours' and now() + interval '6 hours'
          and (r.collected_at is null or r.collected_at > now() - interval '6 hours')
      ) x
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

-- Resolves an opaque bag id to its kind and collection hub, locking the row.
-- Bags outside the caller's hubs look like they do not exist.
create function quad_private.enter_staff_bag(p_user uuid, p_bag_id uuid)
returns table (kind text, hub_id text, campus_id text, ready_at timestamptz)
language plpgsql
set search_path = ''
as $$
declare
  v_bag public.order_bags%rowtype;
  v_res public.scheduled_reservations%rowtype;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_bag from public.order_bags b where b.participant_id = p_bag_id for update;
  if found then
    return query
      select 'pool'::text, coalesce(v_bag.alternate_hub_id, c.hub_id)::text, h.campus_id::text, o.arrive_at
      from public.orders o join public.checkouts c on c.pool_id = o.pool_id
      join public.campus_hubs h on h.id = coalesce(v_bag.alternate_hub_id, c.hub_id)
      where o.id = v_bag.order_id and quad_private.can_staff_hub(p_user, coalesce(v_bag.alternate_hub_id, c.hub_id));
  else
    select * into v_res from public.scheduled_reservations r where r.id = p_bag_id and r.cancelled_at is null for update;
    if found then
      return query
        select 'reservation'::text, v_res.hub_id::text, v_res.campus_id::text,
               w.starts_at + make_interval(mins => w.delay_minutes)
        from public.service_windows w
        where w.id = v_res.window_id and quad_private.can_staff_hub(p_user, v_res.hub_id);
    end if;
  end if;
  if not found then
    raise exception 'That bag could not be found at your hubs.' using errcode = 'QA480';
  end if;
end;
$$;

create function quad_private.staff_bag_json(p_bag_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select quad_private.staff_pool_bag(b) from public.order_bags b where b.participant_id = p_bag_id),
    (select quad_private.staff_reservation_bag(r) from public.scheduled_reservations r where r.id = p_bag_id)
  )
$$;

-- 200 in every outcome; wrong codes persist their attempt count.
create function public.staff_verify(p_bag_id uuid, p_code text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_ctx record;
  v_pool public.order_bags%rowtype;
  v_res public.scheduled_reservations%rowtype;
  v_attempts integer;
  v_collected timestamptz;
  v_verified timestamptz;
  v_issued timestamptz;
  v_code text;
begin
  select * into v_ctx from quad_private.enter_staff_bag(v_user, p_bag_id);
  if v_ctx.kind = 'pool' then
    select * into v_pool from public.order_bags b where b.participant_id = p_bag_id;
    v_attempts := v_pool.staff_failed_attempts; v_collected := v_pool.collected_at;
    v_verified := v_pool.verified_at; v_issued := v_pool.code_issued_at; v_code := quad_private.bag_code(v_pool);
  else
    select * into v_res from public.scheduled_reservations r where r.id = p_bag_id;
    v_attempts := v_res.staff_failed_attempts; v_collected := v_res.collected_at;
    v_verified := v_res.verified_at; v_issued := v_res.code_issued_at;
    v_code := quad_private.pickup_code('reservation:' || v_res.id::text, v_res.code_epoch);
  end if;

  if quad_private.seen_ops_request(v_user, p_request_id, 'staff_verify', p_bag_id::text) then
    return jsonb_build_object('ok', v_verified is not null, 'bag', quad_private.staff_bag_json(p_bag_id))
      || case
           when v_verified is not null then '{}'::jsonb
           when v_attempts >= 3 then jsonb_build_object('code', 'locked')
           else jsonb_build_object('code', 'wrong_code', 'attemptsLeft', 3 - v_attempts)
         end;
  end if;
  if v_collected is not null then
    raise exception 'This bag was already collected.' using errcode = 'QA482';
  end if;
  if now() < v_ctx.ready_at then
    raise exception 'This bag has not reached the hub yet.' using errcode = 'QA439';
  end if;
  if v_attempts >= 3 then
    return jsonb_build_object('ok', false, 'code', 'locked', 'bag', quad_private.staff_bag_json(p_bag_id));
  end if;
  if now() > coalesce(v_issued, v_ctx.ready_at) + interval '12 hours' then
    return jsonb_build_object('ok', false, 'code', 'expired', 'bag', quad_private.staff_bag_json(p_bag_id));
  end if;

  if p_code is null or p_code !~ '^[0-9]{6}$' or p_code <> v_code then
    if v_ctx.kind = 'pool' then
      update public.order_bags b set staff_failed_attempts = b.staff_failed_attempts + 1, version = b.version + 1
        where b.participant_id = p_bag_id;
    else
      update public.scheduled_reservations r set staff_failed_attempts = r.staff_failed_attempts + 1, version = r.version + 1
        where r.id = p_bag_id;
    end if;
    perform quad_private.audit(v_user, v_ctx.campus_id, 'bag', p_bag_id::text, 'verify_failed', null,
      jsonb_build_object('attemptsLeft', 2 - v_attempts));
    perform quad_private.mark_ops_request(v_user, p_request_id, 'staff_verify', p_bag_id::text);
    if v_attempts + 1 >= 3 then
      return jsonb_build_object('ok', false, 'code', 'locked', 'bag', quad_private.staff_bag_json(p_bag_id));
    end if;
    return jsonb_build_object('ok', false, 'code', 'wrong_code', 'attemptsLeft', 2 - v_attempts,
                              'bag', quad_private.staff_bag_json(p_bag_id));
  end if;

  if v_ctx.kind = 'pool' then
    update public.order_bags b set verified_at = now(), version = b.version + 1 where b.participant_id = p_bag_id;
  else
    update public.scheduled_reservations r set verified_at = now(), version = r.version + 1 where r.id = p_bag_id;
    perform quad_private.reservation_event(p_bag_id, 'verified', 'staff');
  end if;
  perform quad_private.audit(v_user, v_ctx.campus_id, 'bag', p_bag_id::text, 'verified', null, null);
  perform quad_private.mark_ops_request(v_user, p_request_id, 'staff_verify', p_bag_id::text);
  return jsonb_build_object('ok', true, 'bag', quad_private.staff_bag_json(p_bag_id));
end;
$$;

-- Unlocks a bag after checking the student's identity in person, and issues
-- a new code (the old one stops working).
create function public.staff_recover(p_bag_id uuid, p_reason text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_ctx record;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_ctx from quad_private.enter_staff_bag(v_user, p_bag_id);
  if quad_private.seen_ops_request(v_user, p_request_id, 'staff_recover', p_bag_id::text) then
    return quad_private.staff_bag_json(p_bag_id);
  end if;
  if length(v_reason) not between 3 and 200 then
    raise exception 'Give a short reason for the recovery.' using errcode = 'QA400';
  end if;
  if v_ctx.kind = 'pool' then
    if exists (select 1 from public.order_bags b where b.participant_id = p_bag_id and b.collected_at is not null) then
      raise exception 'This bag was already collected.' using errcode = 'QA482';
    end if;
    update public.order_bags b
      set staff_failed_attempts = 0, failed_attempts = 0, verified_at = null,
          code_epoch = b.code_epoch + 1, code_issued_at = now(), version = b.version + 1
      where b.participant_id = p_bag_id;
  else
    if exists (select 1 from public.scheduled_reservations r where r.id = p_bag_id and r.collected_at is not null) then
      raise exception 'This bag was already collected.' using errcode = 'QA482';
    end if;
    update public.scheduled_reservations r
      set staff_failed_attempts = 0, verified_at = null, code_epoch = r.code_epoch + 1,
          code_issued_at = now(), version = r.version + 1
      where r.id = p_bag_id;
    perform quad_private.reservation_event(p_bag_id, 'recovered', 'staff');
  end if;
  -- The reason is free text from staff; it is kept in audit history only.
  perform quad_private.audit(v_user, v_ctx.campus_id, 'bag', p_bag_id::text, 'recovered', null,
    jsonb_build_object('reason', v_reason));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'staff_recover', p_bag_id::text);
  return quad_private.staff_bag_json(p_bag_id);
end;
$$;

create function public.staff_collect(p_bag_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_ctx record;
  v_order uuid;
  v_verified timestamptz;
  v_collected timestamptz;
begin
  select * into v_ctx from quad_private.enter_staff_bag(v_user, p_bag_id);
  if quad_private.seen_ops_request(v_user, p_request_id, 'staff_collect', p_bag_id::text) then
    return quad_private.staff_bag_json(p_bag_id);
  end if;
  if v_ctx.kind = 'pool' then
    select b.order_id, b.verified_at, b.collected_at into v_order, v_verified, v_collected
      from public.order_bags b where b.participant_id = p_bag_id;
  else
    select r.verified_at, r.collected_at into v_verified, v_collected
      from public.scheduled_reservations r where r.id = p_bag_id;
  end if;
  if v_collected is not null then
    raise exception 'This bag was already collected.' using errcode = 'QA482';
  end if;
  if v_verified is null then
    raise exception 'Verify the pickup code first.' using errcode = 'QA481';
  end if;
  if v_ctx.kind = 'pool' then
    update public.order_bags b set collected_at = now(), version = b.version + 1 where b.participant_id = p_bag_id;
    perform quad_private.complete_if_collected(v_order);
  else
    update public.scheduled_reservations r set collected_at = now(), version = r.version + 1, updated_at = now()
      where r.id = p_bag_id;
    perform quad_private.reservation_event(p_bag_id, 'collected', 'staff');
  end if;
  perform quad_private.audit(v_user, v_ctx.campus_id, 'bag', p_bag_id::text, 'collected', null, null);
  perform quad_private.mark_ops_request(v_user, p_request_id, 'staff_collect', p_bag_id::text);
  return quad_private.staff_bag_json(p_bag_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Vendor batches
-- ---------------------------------------------------------------------------

create function quad_private.vendor_status_rank(p_status text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select array_position(array['new', 'accepted', 'preparing', 'ready_for_dispatch'], p_status)
$$;

create function quad_private.pool_batch_json(p_order_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'ref', 'P-' || upper(substr(replace(o.id::text, '-', ''), 1, 6)),
    'kind', 'pool',
    'hubName', h.name,
    'dispatchWindow', quad_private.ops_hhmm(o.dispatch_at),
    'status', o.vendor_status,
    'bagCount', (select count(*) from public.order_bags b where b.order_id = o.id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('itemId', i.item_id, 'name', i.name, 'quantity', i.quantity) order by i.name)
      from (
        select l.item_id, min(l.name) as name, sum(l.quantity)::int as quantity
        from public.checkout_lines l
        join public.order_bags b on b.participant_id = l.owner_id and b.order_id = o.id
        where l.pool_id = o.pool_id
          and not exists (select 1 from public.order_adjustments a where a.order_id = o.id and a.item_id = l.item_id)
        group by l.item_id
      ) i
    ), '[]'::jsonb),
    'requotePending', exists (select 1 from public.order_adjustments a where a.order_id = o.id and a.acknowledged_at is null),
    'version', o.vendor_version
  )
  from public.orders o
  join public.checkouts c on c.pool_id = o.pool_id
  join public.campus_hubs h on h.id = c.hub_id
  where o.id = p_order_id
$$;

create function quad_private.window_batch_json(p_window_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', w.id,
    'ref', 'Z-' || replace(quad_private.ops_hhmm(w.starts_at), ':', ''),
    'kind', 'reservation',
    'hubName', h.name,
    'dispatchWindow', quad_private.ops_hhmm(w.starts_at) || '–' || quad_private.ops_hhmm(w.ends_at),
    'status', w.vendor_status,
    'bagCount', (select count(*) from public.scheduled_reservations r where r.window_id = w.id and r.cancelled_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('itemId', i.item_id, 'name', i.name, 'quantity', i.quantity) order by i.name)
      from (
        select l ->> 'itemId' as item_id, min(l ->> 'name') as name, sum((l ->> 'quantity')::int)::int as quantity
        from public.scheduled_reservations r, jsonb_array_elements(r.lines) l
        where r.window_id = w.id and r.cancelled_at is null and not coalesce((l ->> 'removed')::boolean, false)
        group by l ->> 'itemId'
      ) i
    ), '[]'::jsonb),
    'requotePending', false,
    'version', w.version
  )
  from public.service_windows w
  join public.campus_hubs h on h.id = w.hub_id
  where w.id = p_window_id
$$;

-- The restaurant a vendor call acts on: the requested one if in scope, else
-- the caller's first.
create function quad_private.vendor_restaurant(p_user uuid, p_restaurant text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id text;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if p_restaurant is not null then
    if not quad_private.can_vend(p_user, p_restaurant) then
      raise exception 'Vendors only.' using errcode = 'QA403';
    end if;
    return p_restaurant;
  end if;
  select r.restaurant_id into v_id from quad_private.role_assignments r
    where r.user_id = p_user and r.role = 'vendor' order by r.restaurant_id limit 1;
  if v_id is null then
    raise exception 'Vendors only.' using errcode = 'QA403';
  end if;
  return v_id;
end;
$$;

create function quad_private.vendor_batches(p_restaurant text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(b.batch order by b.sort_at, b.batch ->> 'id'), '[]'::jsonb)
  from (
    select quad_private.pool_batch_json(o.id) as batch, o.dispatch_at as sort_at
    from public.orders o join public.checkouts c on c.pool_id = o.pool_id
    where c.restaurant_id = p_restaurant and o.completed_at is null and o.created_at > now() - interval '24 hours'
    union all
    select quad_private.window_batch_json(w.id), w.starts_at
    from public.service_windows w
    where w.restaurant_id = p_restaurant
      and w.starts_at between now() - interval '2 hours' and now() + interval '24 hours'
      and exists (select 1 from public.scheduled_reservations r where r.window_id = w.id and r.cancelled_at is null)
  ) b
$$;

create function public.vendor_orders(p_restaurant_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant text := quad_private.vendor_restaurant(auth.uid(), p_restaurant_id);
begin
  return jsonb_build_object('batches', quad_private.vendor_batches(v_restaurant), 'serverTime', quad_private.iso(now()));
end;
$$;

create function public.vendor_menu(p_restaurant_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant text := quad_private.vendor_restaurant(auth.uid(), p_restaurant_id);
begin
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.name, 'pricePaise', m.price_paise, 'available', m.available, 'version', m.version
    ) order by m.sort_order, m.id)
    from public.menu_items m where m.restaurant_id = v_restaurant
  ), '[]'::jsonb));
end;
$$;

-- Open checkouts with the item re-quote on their next read (existing path);
-- confirmed amounts are snapshots and never rise.
create function public.vendor_set_availability(p_item_id text, p_available boolean, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_item public.menu_items%rowtype;
  v_campus text;
begin
  select * into v_item from public.menu_items m where m.id = p_item_id for update;
  if not found or not quad_private.can_vend(v_user, v_item.restaurant_id) then
    raise exception 'That item could not be found.' using errcode = 'QA421';
  end if;
  if not quad_private.seen_ops_request(v_user, p_request_id, 'menu_availability', p_item_id) then
    if v_item.version <> p_version then
      raise exception 'This item changed. Refresh to see the latest.' using errcode = 'QA409';
    end if;
    if p_available is null then
      raise exception 'That change is not valid.' using errcode = 'QA400';
    end if;
    update public.menu_items m set available = p_available, version = m.version + 1, updated_at = now()
      where m.id = p_item_id;
    select r.campus_id into v_campus from public.restaurants r where r.id = v_item.restaurant_id;
    perform quad_private.audit(v_user, v_campus, 'vendor_menu', p_item_id, 'availability',
      jsonb_build_object('available', v_item.available), jsonb_build_object('available', p_available));
    perform quad_private.mark_ops_request(v_user, p_request_id, 'menu_availability', p_item_id);
  end if;
  return (select jsonb_build_object('id', m.id, 'name', m.name, 'pricePaise', m.price_paise,
                                    'available', m.available, 'version', m.version)
          from public.menu_items m where m.id = p_item_id);
end;
$$;

-- Forward-only preparation status for a batch (pool order or Zero-Wait window).
create function public.vendor_set_batch_status(p_batch_id uuid, p_status text, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders%rowtype;
  v_window public.service_windows%rowtype;
  v_restaurant text;
  v_campus text;
  v_current text;
  v_version integer;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_order from public.orders o where o.id = p_batch_id for update;
  if found then
    select c.restaurant_id into v_restaurant from public.checkouts c where c.pool_id = v_order.pool_id;
    v_current := v_order.vendor_status; v_version := v_order.vendor_version;
  else
    select * into v_window from public.service_windows w where w.id = p_batch_id for update;
    if found then
      v_restaurant := v_window.restaurant_id; v_current := v_window.vendor_status; v_version := v_window.version;
    end if;
  end if;
  if v_restaurant is null or not quad_private.can_vend(v_user, v_restaurant) then
    raise exception 'That batch could not be found.' using errcode = 'QA485';
  end if;
  if quad_private.seen_ops_request(v_user, p_request_id, 'batch_status', p_batch_id::text) then
    return coalesce(quad_private.pool_batch_json(p_batch_id), quad_private.window_batch_json(p_batch_id));
  end if;
  if v_version <> p_version then
    raise exception 'This batch changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if quad_private.vendor_status_rank(p_status) is null
     or quad_private.vendor_status_rank(p_status) <= quad_private.vendor_status_rank(v_current) then
    raise exception 'Batches only move forward.' using errcode = 'QA486';
  end if;
  select r.campus_id into v_campus from public.restaurants r where r.id = v_restaurant;

  if v_order.id is not null then
    -- Keep the timeline consistent: starting or finishing early moves the
    -- remaining steps earlier, never later.
    update public.orders o set
      vendor_status = p_status,
      vendor_version = o.vendor_version + 1,
      preparing_at = case when p_status in ('preparing', 'ready_for_dispatch') then least(o.preparing_at, now()) else o.preparing_at end,
      arrive_at = case when p_status = 'ready_for_dispatch' and o.dispatch_at > now()
                       then o.arrive_at - (o.dispatch_at - now()) else o.arrive_at end,
      dispatch_at = case when p_status = 'ready_for_dispatch' then least(o.dispatch_at, now()) else o.dispatch_at end,
      updated_at = now()
    where o.id = p_batch_id;
  else
    update public.service_windows w set vendor_status = p_status, version = w.version + 1, updated_at = now()
      where w.id = p_batch_id;
  end if;
  perform quad_private.audit(v_user, v_campus, 'vendor_order', p_batch_id::text, 'status',
    jsonb_build_object('status', v_current), jsonb_build_object('status', p_status));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'batch_status', p_batch_id::text);
  return coalesce(quad_private.pool_batch_json(p_batch_id), quad_private.window_batch_json(p_batch_id));
end;
$$;

-- Removes an item from a paid batch. Each affected student gets a simulated
-- refund of that item's catalog value, capped at what they paid, and a
-- notification. Totals only decrease.
create function public.vendor_mark_unavailable(p_batch_id uuid, p_item_id text, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders%rowtype;
  v_window public.service_windows%rowtype;
  v_restaurant text;
  v_campus text;
  v_item public.menu_items%rowtype;
  v_affected integer := 0;
  v_res record;
  v_refund bigint;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_order from public.orders o where o.id = p_batch_id for update;
  if found then
    select c.restaurant_id into v_restaurant from public.checkouts c where c.pool_id = v_order.pool_id;
  else
    select * into v_window from public.service_windows w where w.id = p_batch_id for update;
    v_restaurant := v_window.restaurant_id;
  end if;
  if v_restaurant is null or not quad_private.can_vend(v_user, v_restaurant) then
    raise exception 'That batch could not be found.' using errcode = 'QA485';
  end if;
  select * into v_item from public.menu_items m where m.id = p_item_id and m.restaurant_id = v_restaurant;
  if not found then
    raise exception 'That item could not be found.' using errcode = 'QA421';
  end if;
  select r.campus_id into v_campus from public.restaurants r where r.id = v_restaurant;

  if not quad_private.seen_ops_request(v_user, p_request_id, 'batch_unavailable', p_batch_id::text || ':' || p_item_id) then
    if v_order.id is not null then
      if v_order.vendor_version <> p_version then
        raise exception 'This batch changed. Refresh to see the latest.' using errcode = 'QA409';
      end if;
      if v_order.vendor_status = 'ready_for_dispatch' or now() >= v_order.dispatch_at then
        raise exception 'This batch has left the kitchen.' using errcode = 'QA486';
      end if;
      -- Owned lines plus portion-weighted shares of shared lines.
      with values_by_participant as (
        select l.owner_id as pid, l.quantity::bigint * (l.unit_price_paise + l.unit_packaging_paise + l.unit_tax_paise) as amount
        from public.checkout_lines l where l.pool_id = v_order.pool_id and l.item_id = p_item_id and not l.shared
        union all
        select a.id, a.share
        from public.checkout_lines l
        cross join lateral quad_private.allocate(
          l.quantity::bigint * (l.unit_price_paise + l.unit_packaging_paise + l.unit_tax_paise),
          (select array_agg(p.participant_id order by p.participant_id) from public.checkout_portions p where p.line_id = l.id),
          (select array_agg(p.portions::bigint order by p.participant_id) from public.checkout_portions p where p.line_id = l.id)
        ) a
        where l.pool_id = v_order.pool_id and l.item_id = p_item_id and l.shared
      ), refunds as (
        select b.participant_id, b.user_id,
               least(sum(v.amount), b.total_paise - coalesce((
                 select sum(x.refund_paise) from public.order_adjustments x
                 where x.order_id = b.order_id and x.participant_id = b.participant_id), 0)) as refund
        from values_by_participant v
        join public.order_bags b on b.participant_id = v.pid and b.order_id = v_order.id
        group by b.participant_id, b.user_id, b.total_paise, b.order_id
      ), inserted as (
        insert into public.order_adjustments (order_id, participant_id, item_id, item_name, refund_paise)
        select v_order.id, r.participant_id, p_item_id, v_item.name, greatest(r.refund, 0)
        from refunds r
        on conflict (order_id, participant_id, item_id) do nothing
        returning participant_id
      )
      select count(*) into v_affected from inserted;
      perform quad_private.notify(b.user_id, 'order_adjustment', v_item.name || ' is unavailable',
          'The restaurant removed it from your order. A simulated refund was recorded. Open your order to review.',
          '/orders/' || v_order.id::text, 'adjust:' || v_order.id::text || ':' || p_item_id)
        from public.order_adjustments a join public.order_bags b on b.participant_id = a.participant_id
        where a.order_id = v_order.id and a.item_id = p_item_id;
      update public.orders o set vendor_version = o.vendor_version + 1, updated_at = now() where o.id = v_order.id;
    else
      if v_window.version <> p_version then
        raise exception 'This batch changed. Refresh to see the latest.' using errcode = 'QA409';
      end if;
      if v_window.vendor_status = 'ready_for_dispatch' then
        raise exception 'This batch has left the kitchen.' using errcode = 'QA486';
      end if;
      for v_res in
        select r.* from public.scheduled_reservations r
        where r.window_id = v_window.id and r.cancelled_at is null and r.collected_at is null
          and exists (select 1 from jsonb_array_elements(r.lines) l
                      where l ->> 'itemId' = p_item_id and not coalesce((l ->> 'removed')::boolean, false))
        order by r.id
        for update
      loop
        select least(sum((l ->> 'quantity')::bigint * ((l ->> 'pricePaise')::bigint + (l ->> 'packagingPaise')::bigint
                                                        + (l ->> 'taxPaise')::bigint)),
                     v_res.total_paise - v_res.refunded_paise)
          into v_refund
          from jsonb_array_elements(v_res.lines) l where l ->> 'itemId' = p_item_id;
        update public.scheduled_reservations r set
          lines = (select jsonb_agg(case when l ->> 'itemId' = p_item_id then l || '{"removed": true}'::jsonb else l end)
                   from jsonb_array_elements(r.lines) l),
          refunded_paise = r.refunded_paise + v_refund,
          version = r.version + 1, updated_at = now()
        where r.id = v_res.id;
        perform quad_private.reservation_event(v_res.id, 'item_removed', 'vendor', jsonb_build_object('itemId', p_item_id));
        perform quad_private.notify(v_res.user_id, 'reservation_change', v_item.name || ' is unavailable',
          'The restaurant removed it from your reservation. A simulated refund was recorded.',
          '/zero-wait?reservation=' || v_res.id::text, 'adjust:' || v_res.id::text || ':' || p_item_id);
        v_affected := v_affected + 1;
      end loop;
      update public.service_windows w set version = w.version + 1, updated_at = now() where w.id = v_window.id;
    end if;
    perform quad_private.audit(v_user, v_campus, 'vendor_order', p_batch_id::text, 'item_unavailable', null,
      jsonb_build_object('itemId', p_item_id, 'affected', v_affected));
    perform quad_private.mark_ops_request(v_user, p_request_id, 'batch_unavailable', p_batch_id::text || ':' || p_item_id);
  end if;

  return jsonb_build_object(
    'batch', coalesce(quad_private.pool_batch_json(p_batch_id), quad_private.window_batch_json(p_batch_id)),
    'item', (select jsonb_build_object('id', m.id, 'name', m.name, 'pricePaise', m.price_paise,
                                       'available', m.available, 'version', m.version)
             from public.menu_items m where m.id = p_item_id),
    'studentsToReconfirm', v_affected
  );
end;
$$;

create function public.vendor_demand(p_restaurant_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_restaurant text := quad_private.vendor_restaurant(auth.uid(), p_restaurant_id);
  v_prep integer;
begin
  select r.prep_minutes into v_prep from public.restaurants r where r.id = v_restaurant;
  return jsonb_build_object(
    'generatedAt', quad_private.iso(now()),
    'suppressedBelow', 0,
    'windows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'window', quad_private.ops_hhmm(w.starts_at) || '–' || quad_private.ops_hhmm(w.ends_at),
        'hubName', h.name,
        'reservedOrders', w.reserved,
        'estimatedPrepMinutes', v_prep
      ) order by w.starts_at)
      from public.service_windows w join public.campus_hubs h on h.id = w.hub_id
      where w.restaurant_id = v_restaurant and w.reserved > 0
        and w.starts_at between now() and now() + interval '24 hours'
    ), '[]'::jsonb),
    'pooled', coalesce((
      select jsonb_agg(jsonb_build_object('hubName', x.hub_name, 'openPools', x.pools, 'pooledItems', x.items) order by x.hub_name)
      from (
        select h.name as hub_name, count(distinct p.id)::int as pools,
               coalesce(sum(ci.quantity), 0)::int as items
        from public.pools p
        join public.campus_hubs h on h.id = p.hub_id
        left join public.pool_members pm on pm.pool_id = p.id and pm.status = 'ACTIVE'
        left join public.carts c on c.user_id = pm.user_id and c.hub_id = p.hub_id and c.restaurant_id = p.restaurant_id
        left join public.cart_items ci on ci.cart_id = c.id
        where p.restaurant_id = v_restaurant and p.status = 'OPEN' and p.closes_at > now()
        group by h.name
      ) x
    ), '[]'::jsonb),
    'workload', jsonb_build_object(
      'estimatedMinutes', (
        select coalesce(sum(case when (b ->> 'status') in ('new', 'accepted', 'preparing') then 1 else 0 end), 0)::int * v_prep
        from jsonb_array_elements(quad_private.vendor_batches(v_restaurant)) b
      ),
      'basis', 'Open batches × typical preparation time (' || v_prep || ' minutes). An estimate, not a commitment.'
    )
  );
end;
$$;

create function public.vendor_overview(p_restaurant_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_restaurant text := quad_private.vendor_restaurant(v_user, p_restaurant_id);
  v_batches jsonb := quad_private.vendor_batches(v_restaurant);
begin
  return jsonb_build_object(
    'restaurant', (select jsonb_build_object('id', r.id, 'name', r.name) from public.restaurants r where r.id = v_restaurant),
    'restaurants', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) order by r.id)
      from public.restaurants r where quad_private.can_vend(v_user, r.id)
    ), '[]'::jsonb),
    'openBatches', (select count(*) from jsonb_array_elements(v_batches) b where b ->> 'status' <> 'ready_for_dispatch'),
    'itemsToPrepare', (
      select coalesce(sum((i ->> 'quantity')::int), 0)
      from jsonb_array_elements(v_batches) b, jsonb_array_elements(b -> 'items') i
      where b ->> 'status' <> 'ready_for_dispatch'
    ),
    'nextDispatch', (
      select quad_private.iso(min(o.dispatch_at)) from public.orders o join public.checkouts c on c.pool_id = o.pool_id
      where c.restaurant_id = v_restaurant and o.dispatch_at > now() and o.completed_at is null
    ),
    'alerts', coalesce((
      select jsonb_agg(a order by a ->> 'id')
      from (
        select jsonb_build_object('id', 'unavailable', 'tone', 'warning',
                 'message', count(*) || ' menu item' || case when count(*) = 1 then ' is' else 's are' end || ' marked unavailable.') as a
        from public.menu_items m where m.restaurant_id = v_restaurant and not m.available
        having count(*) > 0
        union all
        select jsonb_build_object('id', 'delayed', 'tone', 'warning',
                 'message', count(*) || ' pickup window' || case when count(*) = 1 then ' is' else 's are' end || ' running late.')
        from public.service_windows w
        where w.restaurant_id = v_restaurant and w.delay_minutes > 0 and w.ends_at > now()
        having count(*) > 0
        union all
        select jsonb_build_object('id', 'requote', 'tone', 'info',
                 'message', 'Students are reviewing removed items on ' || count(*) || ' batch(es).')
        from jsonb_array_elements(v_batches) b where (b ->> 'requotePending')::boolean
        having count(*) > 0
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

alter table public.order_adjustments enable row level security;
revoke all on table public.order_adjustments from anon, authenticated;
revoke execute on all functions in schema quad_private from public, anon, authenticated;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'acknowledge_order_adjustments(uuid)',
    'staff_hubs()',
    'staff_bags(text)',
    'staff_verify(uuid, text, uuid)',
    'staff_recover(uuid, text, uuid)',
    'staff_collect(uuid, uuid)',
    'vendor_orders(text)',
    'vendor_menu(text)',
    'vendor_set_availability(text, boolean, integer, uuid)',
    'vendor_set_batch_status(uuid, text, integer, uuid)',
    'vendor_mark_unavailable(uuid, text, integer, uuid)',
    'vendor_demand(text)',
    'vendor_overview(text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', v_fn);
    execute format('grant execute on function public.%s to authenticated', v_fn);
  end loop;
end;
$$;
