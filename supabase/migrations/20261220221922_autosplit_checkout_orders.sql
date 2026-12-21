-- Round 4: AutoSplit checkout, versioned quotes, simulated payment, orders and
-- private pickup.
--
-- When a pool LOCKS, a checkout opens with a frozen snapshot of each member's
-- cart. Amounts are computed here, in the database, from trusted snapshot
-- prices, and stored per quote version. Students only ever reference a
-- version; no amount is accepted from a client. Any change to amounts bumps
-- the quote version, resets every confirmation and voids simulated payments on
-- the old version, so a confirmed charge never changes silently.
--
-- The allocation mirrors src/lib/checkout/autosplit.ts: largest remainder,
-- ties broken by participant ID (text order), equal mode along a cumulative
-- path. Tests cross-check both implementations.
--
-- Lock order extends Round 3: user-hub advisory lock, pool row, checkout row,
-- then cart rows.
--
-- Errors (see earlier migrations for the rest):
--   QA407 unknown_checkout   QA408 unknown_order     QA435 checkout_closed
--   QA436 not_confirmed      QA438 pickup_locked     QA439 pickup_not_ready
--   QA440 invalid_split
-- Outcomes that must persist are returned, not raised, because raising rolls
-- back: {"outcome":"requoted"} → 409 quote_changed and
-- {"outcome":"invalid_code"} → 422 invalid_pickup_code.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Simulated pooled-order offers. Mirrors DEMO_OFFERS in autosplit.ts.
create table public.restaurant_offers (
  restaurant_id public.public_id primary key references public.restaurants (id) on delete cascade,
  label text not null check (length(label) between 1 and 120),
  min_subtotal_paise integer not null check (min_subtotal_paise >= 0),
  discount_paise integer not null check (discount_paise > 0)
);

create table public.checkouts (
  pool_id uuid primary key references public.pools (id) on delete cascade,
  restaurant_id public.public_id not null references public.restaurants (id),
  hub_id public.public_id not null references public.campus_hubs (id),
  status text not null default 'AWAITING_CONFIRMATION'
    check (status in ('AWAITING_CONFIRMATION', 'AWAITING_PAYMENT', 'CONFIRMED', 'CANCELLED')),
  version integer not null default 1 check (version >= 1),
  quote_version integer not null default 1 check (quote_version >= 1),
  confirm_deadline timestamptz not null,
  change_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index checkouts_restaurant_idx on public.checkouts (restaurant_id);
create index checkouts_hub_idx on public.checkouts (hub_id);

create table public.checkout_participants (
  -- Random per-checkout ID used for allocation order. Never exposed with identity.
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.checkouts (pool_id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'PENDING' check (state in ('PENDING', 'CONFIRMED', 'PAID', 'WITHDRAWN')),
  confirmed_quote_version integer,
  paid_quote_version integer,
  equal_vote boolean not null default false,
  previous_quote_version integer,
  previous_total_paise integer,
  cart_version_at_lock integer,
  unique (pool_id, user_id)
);

create index checkout_participants_user_idx on public.checkout_participants (user_id);

create table public.checkout_lines (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.checkouts (pool_id) on delete cascade,
  owner_id uuid not null references public.checkout_participants (id) on delete cascade,
  item_id public.public_id not null references public.menu_items (id),
  name text not null,
  quantity integer not null check (quantity between 1 and 20),
  unit_price_paise integer not null check (unit_price_paise >= 0),
  unit_packaging_paise integer not null check (unit_packaging_paise >= 0),
  unit_tax_paise integer not null check (unit_tax_paise >= 0),
  shared boolean not null default false,
  unique (pool_id, owner_id, item_id)
);

-- One shared dish per item per checkout, so claims can name the item.
create unique index checkout_lines_one_shared_item on public.checkout_lines (pool_id, item_id) where shared;
create index checkout_lines_owner_idx on public.checkout_lines (owner_id);
create index checkout_lines_item_idx on public.checkout_lines (item_id);

create table public.checkout_portions (
  line_id uuid not null references public.checkout_lines (id) on delete cascade,
  participant_id uuid not null references public.checkout_participants (id) on delete cascade,
  portions integer not null check (portions between 1 and 20),
  primary key (line_id, participant_id)
);

create index checkout_portions_participant_idx on public.checkout_portions (participant_id);

-- Immutable quote history.
create table public.checkout_quotes (
  pool_id uuid not null references public.checkouts (pool_id) on delete cascade,
  quote_version integer not null,
  split_mode text not null check (split_mode in ('ITEMIZED', 'EQUAL')),
  discount_label text,
  items_paise bigint not null,
  shared_paise bigint not null,
  packaging_paise bigint not null,
  tax_paise bigint not null,
  delivery_paise bigint not null,
  discount_paise bigint not null,
  total_paise bigint not null check (total_paise >= 0),
  created_at timestamptz not null default now(),
  primary key (pool_id, quote_version)
);

create table public.checkout_shares (
  pool_id uuid not null,
  quote_version integer not null,
  participant_id uuid not null references public.checkout_participants (id) on delete cascade,
  items_paise bigint not null check (items_paise >= 0),
  shared_paise bigint not null check (shared_paise >= 0),
  packaging_paise bigint not null check (packaging_paise >= 0),
  tax_paise bigint not null check (tax_paise >= 0),
  delivery_paise bigint not null check (delivery_paise >= 0),
  discount_paise bigint not null check (discount_paise >= 0),
  rounding_paise integer not null check (rounding_paise >= 0),
  total_paise bigint not null check (total_paise >= 0),
  lines jsonb not null,
  primary key (pool_id, quote_version, participant_id),
  foreign key (pool_id, quote_version) references public.checkout_quotes (pool_id, quote_version) on delete cascade
);

create index checkout_shares_participant_idx on public.checkout_shares (participant_id);

create table public.checkout_payments (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.checkouts (pool_id) on delete cascade,
  participant_id uuid not null references public.checkout_participants (id) on delete cascade,
  quote_version integer not null,
  amount_paise bigint not null check (amount_paise >= 0),
  reference text not null unique,
  status text not null check (status in ('SUCCEEDED', 'VOIDED')),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  unique (participant_id, quote_version)
);

create index checkout_payments_pool_idx on public.checkout_payments (pool_id);

create table public.checkout_requests (
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  action text not null check (action in ('vote', 'share', 'confirm', 'pay', 'withdraw', 'pickup', 'collect')),
  pool_id uuid not null references public.checkouts (pool_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create index checkout_requests_pool_idx on public.checkout_requests (pool_id);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null unique references public.checkouts (pool_id) on delete cascade,
  quote_version integer not null,
  split_mode text not null check (split_mode in ('ITEMIZED', 'EQUAL')),
  created_at timestamptz not null default now(),
  preparing_at timestamptz not null,
  dispatch_at timestamptz not null,
  arrive_at timestamptz not null,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (created_at <= preparing_at and preparing_at <= dispatch_at and dispatch_at <= arrive_at)
);

create table public.order_bags (
  order_id uuid not null references public.orders (id) on delete cascade,
  participant_id uuid not null unique references public.checkout_participants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  bag_tag text not null,
  pickup_code text not null check (pickup_code ~ '^[0-9]{6}$'),
  total_paise bigint not null check (total_paise >= 0),
  payment_reference text not null,
  assistance text not null default 'NONE'
    check (assistance in ('NONE', 'STEP_FREE', 'STAFF_HANDOFF', 'ALTERNATE_HUB')),
  alternate_hub_id public.public_id references public.campus_hubs (id),
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  collected_at timestamptz,
  primary key (order_id, participant_id),
  unique (order_id, bag_tag),
  check ((assistance = 'ALTERNATE_HUB') = (alternate_hub_id is not null))
);

create index order_bags_user_idx on public.order_bags (user_id);
create index order_bags_alternate_hub_idx on public.order_bags (alternate_hub_id);

-- ---------------------------------------------------------------------------
-- Access control: everything goes through the functions below.
-- ---------------------------------------------------------------------------

revoke all on table
  public.restaurant_offers, public.checkouts, public.checkout_participants, public.checkout_lines,
  public.checkout_portions, public.checkout_quotes, public.checkout_shares, public.checkout_payments,
  public.checkout_requests, public.orders, public.order_bags
from anon, authenticated;

alter table public.restaurant_offers enable row level security;
alter table public.checkouts enable row level security;
alter table public.checkout_participants enable row level security;
alter table public.checkout_lines enable row level security;
alter table public.checkout_portions enable row level security;
alter table public.checkout_quotes enable row level security;
alter table public.checkout_shares enable row level security;
alter table public.checkout_payments enable row level security;
alter table public.checkout_requests enable row level security;
alter table public.orders enable row level security;
alter table public.order_bags enable row level security;

grant select on table public.restaurant_offers to authenticated;
create policy "Signed-in students read offers" on public.restaurant_offers
  for select to authenticated using (true);

-- Checkout rows hold status and versions only. Participants may read theirs,
-- which also scopes Realtime invalidation to them.
grant select on table public.checkouts to authenticated;
create policy "Participants read their checkout" on public.checkouts
  for select to authenticated using (
    exists (
      select 1 from public.checkout_participants cp
      where cp.pool_id = checkouts.pool_id and cp.user_id = (select auth.uid())
    )
  );

-- Needed by the policy above; owner-only.
grant select on table public.checkout_participants to authenticated;
create policy "Students read own participation" on public.checkout_participants
  for select to authenticated using ((select auth.uid()) = user_id);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.checkouts;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Allocation
-- ---------------------------------------------------------------------------

-- Mirrors DEFAULT_FEE_SCHEDULE in src/lib/pricing.
create function quad_private.delivery_fee_per_student(p_participants integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_participants <= 0 then null
    when p_participants = 1 then 4000
    when p_participants = 2 then 2000
    when p_participants = 3 then 1000
    else 0
  end
$$;

-- Largest-remainder allocation of p_amount by positive weights.
create function quad_private.allocate(p_amount bigint, p_ids uuid[], p_weights bigint[])
returns table (id uuid, share bigint, bumped boolean)
language sql
immutable
set search_path = ''
as $$
  with w as (
    select u.id, u.weight from unnest(p_ids, p_weights) as u (id, weight)
  ),
  t as (select sum(w.weight)::bigint as total from w),
  b as (
    select w.id, (p_amount * w.weight) / t.total as fl, (p_amount * w.weight) % t.total as rem
    from w, t
  ),
  r as (
    select b.id, b.fl,
      row_number() over (order by b.rem desc, b.id::text collate "C" asc) as rn,
      p_amount - sum(b.fl) over () as leftover
    from b
  )
  select r.id, r.fl + case when r.rn <= r.leftover then 1 else 0 end, r.rn <= r.leftover
  from r
$$;

-- Computes and stores the quote for the checkout's current quote_version.
create function quad_private.compute_quote(p_pool_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_checkout public.checkouts%rowtype;
  v_n integer;
  v_mode text;
  v_line public.checkout_lines%rowtype;
  v_ids uuid[];
  v_weights bigint[];
  v_total_portions integer;
  v_food bigint;
  v_discount bigint := 0;
  v_label text;
  v_offer public.restaurant_offers%rowtype;
  v_pack bigint;
  v_tax bigint;
  v_delivery bigint;
  v_net bigint;
begin
  select * into v_checkout from public.checkouts c where c.pool_id = p_pool_id;

  create temporary table if not exists quad_split (
    pid uuid primary key,
    items bigint, shared bigint, pack bigint, tax bigint,
    discount bigint, delivery bigint, rounding integer, lines jsonb
  ) on commit drop;
  -- `where true`: the Data API loads pg_safeupdate, which rejects unqualified writes.
  delete from pg_temp.quad_split where true;

  insert into pg_temp.quad_split
    select cp.id, 0, 0, 0, 0, 0, 0, 0, '[]'::jsonb
    from public.checkout_participants cp
    where cp.pool_id = p_pool_id and cp.state <> 'WITHDRAWN';
  select count(*) into v_n from pg_temp.quad_split;
  if v_n = 0 then
    return;
  end if;

  -- Effective mode: EQUAL only while every active participant votes for it.
  select case when bool_and(cp.equal_vote) then 'EQUAL' else 'ITEMIZED' end into v_mode
    from public.checkout_participants cp
    where cp.pool_id = p_pool_id and cp.state <> 'WITHDRAWN';

  -- Own lines.
  update pg_temp.quad_split s
    set items = o.items, pack = o.pack, tax = o.tax, lines = o.lines
    from (
      select l.owner_id,
        sum(l.unit_price_paise::bigint * l.quantity) as items,
        sum(l.unit_packaging_paise::bigint * l.quantity) as pack,
        sum(l.unit_tax_paise::bigint * l.quantity) as tax,
        jsonb_agg(jsonb_build_object(
          'itemId', l.item_id, 'name', l.name, 'quantity', l.quantity, 'kind', 'OWN',
          'portions', null, 'totalPortions', null,
          'amountPaise', l.unit_price_paise::bigint * l.quantity
        ) order by l.item_id) as lines
      from public.checkout_lines l
      where l.pool_id = p_pool_id and not l.shared
      group by l.owner_id
    ) o
    where s.pid = o.owner_id;

  -- Shared dishes, split by claimed portions.
  for v_line in
    select * from public.checkout_lines l where l.pool_id = p_pool_id and l.shared order by l.item_id
  loop
    select array_agg(cp.participant_id order by cp.participant_id::text collate "C"),
           array_agg(cp.portions::bigint order by cp.participant_id::text collate "C"),
           sum(cp.portions)
      into v_ids, v_weights, v_total_portions
      from public.checkout_portions cp
      join pg_temp.quad_split s on s.pid = cp.participant_id
      where cp.line_id = v_line.id;
    continue when v_ids is null;

    update pg_temp.quad_split s
      set shared = s.shared + a.share,
          rounding = s.rounding + a.bumped::integer,
          lines = s.lines || jsonb_build_array(jsonb_build_object(
            'itemId', v_line.item_id, 'name', v_line.name, 'quantity', v_line.quantity,
            'kind', 'SHARED', 'portions', w.weight, 'totalPortions', v_total_portions,
            'amountPaise', a.share))
      from quad_private.allocate(v_line.unit_price_paise::bigint * v_line.quantity, v_ids, v_weights) a
      join unnest(v_ids, v_weights) as w (id, weight) on w.id = a.id
      where s.pid = a.id;
    update pg_temp.quad_split s
      set pack = s.pack + a.share, rounding = s.rounding + a.bumped::integer
      from quad_private.allocate(v_line.unit_packaging_paise::bigint * v_line.quantity, v_ids, v_weights) a
      where s.pid = a.id;
    update pg_temp.quad_split s
      set tax = s.tax + a.share, rounding = s.rounding + a.bumped::integer
      from quad_private.allocate(v_line.unit_tax_paise::bigint * v_line.quantity, v_ids, v_weights) a
      where s.pid = a.id;
  end loop;

  -- Simulated offer on the whole order, shared in proportion to food spend.
  select coalesce(sum(s.items + s.shared), 0) into v_food from pg_temp.quad_split s;
  select * into v_offer from public.restaurant_offers o where o.restaurant_id = v_checkout.restaurant_id;
  if found and v_food >= v_offer.min_subtotal_paise then
    v_discount := least(v_offer.discount_paise, v_food);
    v_label := v_offer.label;
  end if;
  if v_discount > 0 then
    select array_agg(s.pid order by s.pid::text collate "C"), array_agg(s.items + s.shared order by s.pid::text collate "C")
      into v_ids, v_weights
      from pg_temp.quad_split s where s.items + s.shared > 0;
    update pg_temp.quad_split s
      set discount = a.share, rounding = s.rounding + a.bumped::integer
      from quad_private.allocate(v_discount, v_ids, v_weights) a
      where s.pid = a.id;
  end if;

  update pg_temp.quad_split s set delivery = quad_private.delivery_fee_per_student(v_n) where true;

  select sum(s.pack), sum(s.tax), sum(s.delivery) into v_pack, v_tax, v_delivery from pg_temp.quad_split s;

  if v_mode = 'EQUAL' then
    v_net := v_food + v_pack + v_tax + v_delivery - v_discount;
    select array_agg(s.pid order by s.pid::text collate "C"), array_agg(1::bigint) into v_ids, v_weights
      from pg_temp.quad_split s;
    update pg_temp.quad_split s
      set items = f.share,
          shared = 0,
          pack = p.share - f.share,
          tax = t.share - p.share,
          delivery = g.share - t.share,
          discount = g.share - n.share,
          rounding = (n.share - v_net / v_n)::integer
      from quad_private.allocate(v_food, v_ids, v_weights) f
      join quad_private.allocate(v_food + v_pack, v_ids, v_weights) p on p.id = f.id
      join quad_private.allocate(v_food + v_pack + v_tax, v_ids, v_weights) t on t.id = f.id
      join quad_private.allocate(v_food + v_pack + v_tax + v_delivery, v_ids, v_weights) g on g.id = f.id
      join quad_private.allocate(v_net, v_ids, v_weights) n on n.id = f.id
      where s.pid = f.id;
  end if;

  insert into public.checkout_quotes (
    pool_id, quote_version, split_mode, discount_label,
    items_paise, shared_paise, packaging_paise, tax_paise, delivery_paise, discount_paise, total_paise
  )
  select p_pool_id, v_checkout.quote_version, v_mode, v_label,
    sum(s.items), sum(s.shared), sum(s.pack), sum(s.tax), sum(s.delivery), sum(s.discount),
    sum(s.items + s.shared + s.pack + s.tax + s.delivery - s.discount)
  from pg_temp.quad_split s;

  insert into public.checkout_shares (
    pool_id, quote_version, participant_id, items_paise, shared_paise, packaging_paise, tax_paise,
    delivery_paise, discount_paise, rounding_paise, total_paise, lines
  )
  select p_pool_id, v_checkout.quote_version, s.pid, s.items, s.shared, s.pack, s.tax,
    s.delivery, s.discount, s.rounding, s.items + s.shared + s.pack + s.tax + s.delivery - s.discount, s.lines
  from pg_temp.quad_split s;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lifecycle helpers
-- ---------------------------------------------------------------------------

-- Opens a checkout for a LOCKED pool with a snapshot of each member's cart.
create function quad_private.open_checkout(p_pool_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pool public.pools%rowtype;
begin
  select * into v_pool from public.pools p where p.id = p_pool_id;
  if v_pool.status <> 'LOCKED' or exists (select 1 from public.checkouts c where c.pool_id = p_pool_id) then
    return;
  end if;

  insert into public.checkouts (pool_id, restaurant_id, hub_id, confirm_deadline)
    values (p_pool_id, v_pool.restaurant_id, v_pool.hub_id, now() + interval '15 minutes');

  insert into public.checkout_participants (pool_id, user_id, cart_version_at_lock)
    select p_pool_id, m.user_id, c.version
    from public.pool_members m
    left join public.carts c on c.user_id = m.user_id and c.hub_id = v_pool.hub_id
    where m.pool_id = p_pool_id and m.status = 'ACTIVE';

  insert into public.checkout_lines (
    pool_id, owner_id, item_id, name, quantity, unit_price_paise, unit_packaging_paise, unit_tax_paise
  )
  select p_pool_id, cp.id, mi.id, mi.name, ci.quantity, mi.price_paise, mi.packaging_paise, mi.tax_paise
  from public.checkout_participants cp
  join public.carts c on c.user_id = cp.user_id and c.hub_id = v_pool.hub_id
  join public.cart_items ci on ci.cart_id = c.id
  join public.menu_items mi on mi.id = ci.item_id
  where cp.pool_id = p_pool_id and mi.restaurant_id = v_pool.restaurant_id;

  perform quad_private.compute_quote(p_pool_id);
end;
$$;

-- Same deadline rule as Round 3, now opening the checkout when a pool locks.
create or replace function quad_private.settle_pool(p_pool_id uuid)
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
    perform quad_private.open_checkout(p_pool_id);
  end if;
end;
$$;

create function quad_private.void_payments(p_pool_id uuid, p_participant_id uuid default null)
returns void
language sql
set search_path = ''
as $$
  update public.checkout_payments pay
    set status = 'VOIDED', voided_at = now()
    where pay.pool_id = p_pool_id and pay.status = 'SUCCEEDED'
      and (p_participant_id is null or pay.participant_id = p_participant_id)
$$;

-- New quote version: resets confirmations and voids simulated payments.
create function quad_private.requote(p_pool_id uuid, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old integer;
begin
  select c.quote_version into v_old from public.checkouts c where c.pool_id = p_pool_id;

  update public.checkout_participants cp
    set previous_quote_version = v_old,
        previous_total_paise = (
          select s.total_paise from public.checkout_shares s
          where s.pool_id = p_pool_id and s.quote_version = v_old and s.participant_id = cp.id
        ),
        state = 'PENDING',
        confirmed_quote_version = null,
        paid_quote_version = null
    where cp.pool_id = p_pool_id and cp.state in ('CONFIRMED', 'PAID');
  perform quad_private.void_payments(p_pool_id);

  update public.checkouts c
    set quote_version = c.quote_version + 1,
        version = c.version + 1,
        status = 'AWAITING_CONFIRMATION',
        change_reason = p_reason,
        updated_at = now()
    where c.pool_id = p_pool_id;
  perform quad_private.compute_quote(p_pool_id);
end;
$$;

-- Cancels a checkout whose confirmation window has ended.
create function quad_private.settle_checkout(p_pool_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.checkouts c
    set status = 'CANCELLED', version = c.version + 1,
        change_reason = 'The confirmation window ended before everyone paid.', updated_at = now()
    where c.pool_id = p_pool_id
      and c.status in ('AWAITING_CONFIRMATION', 'AWAITING_PAYMENT')
      and c.confirm_deadline <= now();
  if found then
    perform quad_private.void_payments(p_pool_id);
  end if;
end;
$$;

-- Removes lines whose items are now unavailable. Returns true when it re-quoted.
create function quad_private.resolve_unavailable(p_pool_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  delete from public.checkout_lines l
    using public.menu_items mi
    where l.pool_id = p_pool_id and mi.id = l.item_id and not mi.available;
  if not found then
    return false;
  end if;
  perform quad_private.requote(p_pool_id, 'An item became unavailable and was removed.');
  return true;
end;
$$;

create function quad_private.share_json(p_pool_id uuid, p_quote_version integer, p_participant_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'lines', s.lines,
    'itemsPaise', s.items_paise,
    'sharedPaise', s.shared_paise,
    'discountPaise', s.discount_paise,
    'packagingPaise', s.packaging_paise,
    'taxPaise', s.tax_paise,
    'deliveryPaise', s.delivery_paise,
    'roundingPaise', s.rounding_paise,
    'totalPaise', s.total_paise
  )
  from public.checkout_shares s
  where s.pool_id = p_pool_id and s.quote_version = p_quote_version and s.participant_id = p_participant_id
$$;

create function quad_private.checkout_json(p_pool_id uuid, p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with c as (select * from public.checkouts where pool_id = p_pool_id),
  me as (select * from public.checkout_participants where pool_id = p_pool_id and user_id = p_user),
  active as (select * from public.checkout_participants where pool_id = p_pool_id and state <> 'WITHDRAWN'),
  q as (
    select q.* from public.checkout_quotes q, c
    where q.pool_id = c.pool_id and q.quote_version = c.quote_version
  )
  select jsonb_build_object(
    'poolId', c.pool_id,
    'restaurantId', c.restaurant_id,
    'hubId', c.hub_id,
    'status', c.status,
    'version', c.version,
    'quoteVersion', c.quote_version,
    'splitMode', coalesce(q.split_mode, 'ITEMIZED'),
    'equalAgreed', (select count(*) from active where equal_vote),
    'myEqualVote', me.equal_vote,
    'participants', (select count(*) from active),
    'confirmed', (select count(*) from active
                   where state in ('CONFIRMED', 'PAID') and confirmed_quote_version = c.quote_version),
    'paid', (select count(*) from active where state = 'PAID' and paid_quote_version = c.quote_version),
    'orderTotalPaise', coalesce(q.total_paise, 0),
    'discount', case when q.discount_paise > 0
      then jsonb_build_object('label', q.discount_label, 'orderDiscountPaise', q.discount_paise) end,
    'sharedDishes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'itemId', l.item_id,
        'name', l.name,
        'quantity', l.quantity,
        'totalPortions', coalesce((
          select sum(cp.portions) from public.checkout_portions cp
          join active a on a.id = cp.participant_id where cp.line_id = l.id), 0),
        'myPortions', coalesce((
          select cp.portions from public.checkout_portions cp
          where cp.line_id = l.id and cp.participant_id = me.id), 0),
        'sharedByMe', l.owner_id = me.id
      ) order by l.item_id)
      from public.checkout_lines l where l.pool_id = c.pool_id and l.shared
    ), '[]'::jsonb),
    'myShare', case when me.state <> 'WITHDRAWN'
      then quad_private.share_json(c.pool_id, c.quote_version, me.id) end,
    'myState', me.state,
    'previousShare', case when me.previous_quote_version is not null
      then jsonb_build_object('quoteVersion', me.previous_quote_version, 'totalPaise', me.previous_total_paise) end,
    'changeReason', c.change_reason,
    'confirmDeadline', quad_private.iso(c.confirm_deadline),
    'orderId', (select o.id from public.orders o where o.pool_id = c.pool_id)
  )
  from c cross join me left join q on true
$$;

create function quad_private.checkout_response(p_pool_id uuid, p_user uuid, p_outcome text default 'ok')
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'checkout', quad_private.checkout_json(p_pool_id, p_user),
    'serverTime', quad_private.iso(now()),
    'outcome', p_outcome
  )
$$;

-- Common prologue: applies deadlines, locks the checkout and finds the caller.
-- Returns the caller's participant row. Raises when the caller is not one.
create function quad_private.enter_checkout(p_pool_id uuid, p_user uuid)
returns public.checkout_participants
language plpgsql
set search_path = ''
as $$
declare
  v_participant public.checkout_participants%rowtype;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if p_pool_id is null then
    raise exception 'Unknown checkout.' using errcode = 'QA407';
  end if;
  perform quad_private.settle_pool(p_pool_id);
  perform 1 from public.checkouts c where c.pool_id = p_pool_id for update;
  if not found then
    raise exception 'Unknown checkout.' using errcode = 'QA407';
  end if;
  select * into v_participant from public.checkout_participants cp
    where cp.pool_id = p_pool_id and cp.user_id = p_user;
  if not found then
    -- Not a participant: indistinguishable from a missing checkout.
    raise exception 'Unknown checkout.' using errcode = 'QA407';
  end if;
  perform quad_private.settle_checkout(p_pool_id);
  return v_participant;
end;
$$;

-- Returns true when this request ID already ran this action on this checkout.
create function quad_private.seen_request(p_user uuid, p_request_id uuid, p_action text, p_pool_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_request public.checkout_requests%rowtype;
begin
  if p_request_id is null then
    raise exception 'A request ID is required.' using errcode = 'QA400';
  end if;
  select * into v_request from public.checkout_requests r
    where r.user_id = p_user and r.request_id = p_request_id;
  if not found then
    return false;
  end if;
  if v_request.action <> p_action or v_request.pool_id <> p_pool_id then
    raise exception 'Request ID already used for another action.' using errcode = 'QA433';
  end if;
  return true;
end;
$$;

create function quad_private.remember_request(p_user uuid, p_request_id uuid, p_action text, p_pool_id uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.checkout_requests (user_id, request_id, action, pool_id)
    values (p_user, p_request_id, p_action, p_pool_id)
$$;

create function quad_private.assert_editable(p_pool_id uuid, p_version integer, p_field text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_checkout public.checkouts%rowtype;
begin
  select * into v_checkout from public.checkouts c where c.pool_id = p_pool_id;
  if v_checkout.status not in ('AWAITING_CONFIRMATION', 'AWAITING_PAYMENT') then
    raise exception 'This checkout can no longer change.' using errcode = 'QA435';
  end if;
  if p_version is null
     or (p_field = 'version' and p_version <> v_checkout.version)
     or (p_field = 'quote' and p_version <> v_checkout.quote_version) then
    raise exception 'Checkout changed. Refresh and try again.' using errcode = 'QA409';
  end if;
end;
$$;

-- Places the order once every active participant has paid the current quote.
create function quad_private.place_order(p_pool_id uuid)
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

  -- Private codes are issued only now that the order is confirmed.
  insert into public.order_bags (
    order_id, participant_id, user_id, bag_tag, pickup_code, total_paise, payment_reference
  )
  select v_order_id, cp.id, cp.user_id,
    'Q-' || (10 + row_number() over (order by extensions.gen_random_bytes(4))),
    lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0'),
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

  -- Clear carts that still hold exactly what was ordered. Carts edited after
  -- lock are left alone.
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

-- ---------------------------------------------------------------------------
-- Pool summary gains the checkout status (additive)
-- ---------------------------------------------------------------------------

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
-- Public checkout functions
-- ---------------------------------------------------------------------------

create function public.get_checkout(p_pool_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.enter_checkout(p_pool_id, v_user);
  return quad_private.checkout_response(p_pool_id, v_user);
end;
$$;

create function public.checkout_vote(p_pool_id uuid, p_equal boolean, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_me public.checkout_participants%rowtype;
  v_before text;
  v_after text;
begin
  v_me := quad_private.enter_checkout(p_pool_id, v_user);
  if quad_private.seen_request(v_user, p_request_id, 'vote', p_pool_id) then
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;
  if p_equal is null then
    raise exception 'Choose a split.' using errcode = 'QA400';
  end if;
  perform quad_private.assert_editable(p_pool_id, p_version, 'version');
  if v_me.state = 'WITHDRAWN' then
    raise exception 'You withdrew from this checkout.' using errcode = 'QA435';
  end if;

  select q.split_mode into v_before from public.checkout_quotes q join public.checkouts c
    on c.pool_id = q.pool_id and c.quote_version = q.quote_version where c.pool_id = p_pool_id;
  update public.checkout_participants cp set equal_vote = p_equal where cp.id = v_me.id;
  update public.checkouts c set version = c.version + 1, updated_at = now() where c.pool_id = p_pool_id;
  select case when bool_and(cp.equal_vote) then 'EQUAL' else 'ITEMIZED' end into v_after
    from public.checkout_participants cp where cp.pool_id = p_pool_id and cp.state <> 'WITHDRAWN';
  if v_after <> v_before then
    perform quad_private.requote(p_pool_id,
      case when v_after = 'EQUAL' then 'Everyone agreed to split equally.'
           else 'The split returned to itemized.' end);
  end if;

  perform quad_private.remember_request(v_user, p_request_id, 'vote', p_pool_id);
  return quad_private.checkout_response(p_pool_id, v_user);
end;
$$;

create function public.checkout_share(
  p_pool_id uuid, p_item_id text, p_portions integer, p_version integer, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_me public.checkout_participants%rowtype;
  v_own public.checkout_lines%rowtype;
  v_shared public.checkout_lines%rowtype;
  v_changed boolean := true;
begin
  v_me := quad_private.enter_checkout(p_pool_id, v_user);
  if quad_private.seen_request(v_user, p_request_id, 'share', p_pool_id) then
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;
  if p_item_id is null or p_portions is null or p_portions not between 0 and 20 then
    raise exception 'Portions must be between 0 and 20.' using errcode = 'QA400';
  end if;
  perform quad_private.assert_editable(p_pool_id, p_version, 'version');
  if v_me.state = 'WITHDRAWN' then
    raise exception 'You withdrew from this checkout.' using errcode = 'QA435';
  end if;

  select * into v_own from public.checkout_lines l
    where l.pool_id = p_pool_id and l.owner_id = v_me.id and l.item_id = p_item_id;
  if found then
    if p_portions = 0 then
      if v_own.shared then
        delete from public.checkout_portions cp where cp.line_id = v_own.id;
        update public.checkout_lines l set shared = false where l.id = v_own.id;
      else
        v_changed := false;
      end if;
    else
      if not v_own.shared and exists (
        select 1 from public.checkout_lines l
        where l.pool_id = p_pool_id and l.item_id = p_item_id and l.shared
      ) then
        raise exception 'Someone already shares this dish. Claim portions of it instead.' using errcode = 'QA440';
      end if;
      update public.checkout_lines l set shared = true where l.id = v_own.id;
      insert into public.checkout_portions (line_id, participant_id, portions)
        values (v_own.id, v_me.id, p_portions)
        on conflict (line_id, participant_id) do update set portions = excluded.portions;
    end if;
  else
    select * into v_shared from public.checkout_lines l
      where l.pool_id = p_pool_id and l.item_id = p_item_id and l.shared;
    if not found then
      raise exception 'That dish is not in this checkout.' using errcode = 'QA440';
    end if;
    if p_portions = 0 then
      delete from public.checkout_portions cp where cp.line_id = v_shared.id and cp.participant_id = v_me.id;
      v_changed := found;
    else
      insert into public.checkout_portions (line_id, participant_id, portions)
        values (v_shared.id, v_me.id, p_portions)
        on conflict (line_id, participant_id) do update set portions = excluded.portions;
    end if;
  end if;

  if v_changed then
    perform quad_private.requote(p_pool_id, 'Shared dish portions changed.');
  end if;
  perform quad_private.remember_request(v_user, p_request_id, 'share', p_pool_id);
  return quad_private.checkout_response(p_pool_id, v_user);
end;
$$;

create function public.checkout_confirm(p_pool_id uuid, p_quote_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_me public.checkout_participants%rowtype;
begin
  v_me := quad_private.enter_checkout(p_pool_id, v_user);
  if quad_private.seen_request(v_user, p_request_id, 'confirm', p_pool_id) then
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;
  perform quad_private.assert_editable(p_pool_id, p_quote_version, 'quote');
  if v_me.state = 'WITHDRAWN' then
    raise exception 'You withdrew from this checkout.' using errcode = 'QA435';
  end if;

  if v_me.state = 'PENDING' then
    if quad_private.resolve_unavailable(p_pool_id) then
      return quad_private.checkout_response(p_pool_id, v_user, 'requoted');
    end if;
    update public.checkout_participants cp
      set state = 'CONFIRMED', confirmed_quote_version = p_quote_version,
          previous_quote_version = null, previous_total_paise = null
      where cp.id = v_me.id;
    update public.checkouts c
      set version = c.version + 1,
          status = case
            when not exists (
              select 1 from public.checkout_participants cp
              where cp.pool_id = p_pool_id and cp.state = 'PENDING'
            ) then 'AWAITING_PAYMENT' else c.status end,
          updated_at = now()
      where c.pool_id = p_pool_id;
  end if;

  perform quad_private.remember_request(v_user, p_request_id, 'confirm', p_pool_id);
  return quad_private.checkout_response(p_pool_id, v_user);
end;
$$;

create function public.checkout_pay(p_pool_id uuid, p_quote_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_me public.checkout_participants%rowtype;
  v_status text;
begin
  v_me := quad_private.enter_checkout(p_pool_id, v_user);
  if quad_private.seen_request(v_user, p_request_id, 'pay', p_pool_id) then
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;
  perform quad_private.assert_editable(p_pool_id, p_quote_version, 'quote');
  if v_me.state = 'WITHDRAWN' then
    raise exception 'You withdrew from this checkout.' using errcode = 'QA435';
  end if;
  if v_me.state = 'PAID' then
    perform quad_private.remember_request(v_user, p_request_id, 'pay', p_pool_id);
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;

  select c.status into v_status from public.checkouts c where c.pool_id = p_pool_id;
  if v_status <> 'AWAITING_PAYMENT' or v_me.state <> 'CONFIRMED' then
    raise exception 'Everyone must confirm before paying.' using errcode = 'QA436';
  end if;
  if quad_private.resolve_unavailable(p_pool_id) then
    return quad_private.checkout_response(p_pool_id, v_user, 'requoted');
  end if;

  -- Simulated payment for the server-computed amount of this quote version.
  insert into public.checkout_payments (pool_id, participant_id, quote_version, amount_paise, reference, status)
    select p_pool_id, v_me.id, p_quote_version, s.total_paise,
      'SIM-' || upper(encode(extensions.gen_random_bytes(5), 'hex')), 'SUCCEEDED'
    from public.checkout_shares s
    where s.pool_id = p_pool_id and s.quote_version = p_quote_version and s.participant_id = v_me.id;
  update public.checkout_participants cp
    set state = 'PAID', paid_quote_version = p_quote_version
    where cp.id = v_me.id;
  update public.checkouts c set version = c.version + 1, updated_at = now() where c.pool_id = p_pool_id;

  if not exists (
    select 1 from public.checkout_participants cp
    where cp.pool_id = p_pool_id and cp.state in ('PENDING', 'CONFIRMED')
  ) then
    perform quad_private.place_order(p_pool_id);
  end if;

  perform quad_private.remember_request(v_user, p_request_id, 'pay', p_pool_id);
  return quad_private.checkout_response(p_pool_id, v_user);
end;
$$;

create function public.checkout_withdraw(p_pool_id uuid, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_me public.checkout_participants%rowtype;
begin
  v_me := quad_private.enter_checkout(p_pool_id, v_user);
  if quad_private.seen_request(v_user, p_request_id, 'withdraw', p_pool_id) then
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;
  if v_me.state = 'WITHDRAWN' then
    perform quad_private.remember_request(v_user, p_request_id, 'withdraw', p_pool_id);
    return quad_private.checkout_response(p_pool_id, v_user);
  end if;
  perform quad_private.assert_editable(p_pool_id, p_version, 'version');

  update public.checkout_participants cp
    set state = 'WITHDRAWN', confirmed_quote_version = null, paid_quote_version = null
    where cp.id = v_me.id;
  perform quad_private.void_payments(p_pool_id, v_me.id);
  -- Their own dishes leave with them, and their claims on others' dishes end.
  delete from public.checkout_lines l where l.owner_id = v_me.id;
  delete from public.checkout_portions cp where cp.participant_id = v_me.id;

  if not exists (
    select 1 from public.checkout_participants cp where cp.pool_id = p_pool_id and cp.state <> 'WITHDRAWN'
  ) then
    update public.checkouts c
      set status = 'CANCELLED', version = c.version + 1,
          change_reason = 'Everyone withdrew.', updated_at = now()
      where c.pool_id = p_pool_id;
    perform quad_private.void_payments(p_pool_id);
  else
    perform quad_private.requote(p_pool_id, 'A participant withdrew. Delivery and shares were recalculated.');
  end if;

  perform quad_private.remember_request(v_user, p_request_id, 'withdraw', p_pool_id);
  return quad_private.checkout_response(p_pool_id, v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Orders and pickup
-- ---------------------------------------------------------------------------

create function quad_private.order_status(p_order public.orders, p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_order.completed_at is not null then 'COMPLETED'
    when p_at >= p_order.arrive_at then 'AT_HUB'
    when p_at >= p_order.dispatch_at then 'OUT_FOR_DELIVERY'
    when p_at >= p_order.preparing_at then 'PREPARING'
    else 'CONFIRMED'
  end
$$;

create function quad_private.order_json(p_order_id uuid, p_user uuid)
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
    'pickupCode', b.pickup_code,
    'collectedAt', quad_private.iso(b.collected_at),
    'pickupAttemptsRemaining', 5 - b.failed_attempts,
    'pickupAssistance', b.assistance,
    'alternateHubId', b.alternate_hub_id,
    'assistanceEditable', now() < o.dispatch_at,
    'estimatedArrival', quad_private.iso(o.arrive_at)
  )
  from public.orders o
  join public.order_bags b on b.order_id = o.id and b.user_id = p_user
  join public.checkouts c on c.pool_id = o.pool_id
  -- Where this student collects: the alternate hub when they chose one.
  join public.campus_hubs h on h.id = coalesce(b.alternate_hub_id, c.hub_id)
  where o.id = p_order_id
$$;

create function quad_private.order_response(p_order_id uuid, p_user uuid, p_outcome text default 'ok')
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'order', quad_private.order_json(p_order_id, p_user),
    'serverTime', quad_private.iso(now()),
    'outcome', p_outcome
  )
$$;

-- Locks the caller's bag. Raises unknown_order for anyone else.
create function quad_private.enter_order(p_order_id uuid, p_user uuid)
returns public.order_bags
language plpgsql
set search_path = ''
as $$
declare
  v_bag public.order_bags%rowtype;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  perform 1 from public.orders o where o.id = p_order_id for update;
  select * into v_bag from public.order_bags b
    where b.order_id = p_order_id and b.user_id = p_user for update;
  if not found then
    raise exception 'Unknown order.' using errcode = 'QA408';
  end if;
  return v_bag;
end;
$$;

create function public.list_orders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to see orders.' using errcode = 'QA401';
  end if;
  return jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'poolId', o.pool_id,
        'restaurantId', c.restaurant_id,
        'hubId', c.hub_id,
        'status', quad_private.order_status(o, now()),
        'createdAt', quad_private.iso(o.created_at),
        'participants', (select count(*) from public.order_bags x where x.order_id = o.id),
        'collectedAt', quad_private.iso(b.collected_at),
        'totalPaise', b.total_paise
      ) order by o.created_at desc, o.id)
      from public.order_bags b
      join public.orders o on o.id = b.order_id
      join public.checkouts c on c.pool_id = o.pool_id
      where b.user_id = v_user
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

create function public.get_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.enter_order(p_order_id, v_user);
  return quad_private.order_response(p_order_id, v_user);
end;
$$;

create function public.order_pickup(
  p_order_id uuid, p_assistance text, p_alternate_hub_id text, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_bag public.order_bags%rowtype;
  v_order public.orders%rowtype;
  v_checkout public.checkouts%rowtype;
begin
  v_bag := quad_private.enter_order(p_order_id, v_user);
  select * into v_order from public.orders o where o.id = p_order_id;
  if quad_private.seen_request(v_user, p_request_id, 'pickup', v_order.pool_id) then
    return quad_private.order_response(p_order_id, v_user);
  end if;
  if p_assistance is null or p_assistance not in ('NONE', 'STEP_FREE', 'STAFF_HANDOFF', 'ALTERNATE_HUB')
     or ((p_assistance = 'ALTERNATE_HUB') <> (p_alternate_hub_id is not null)) then
    raise exception 'Choose a pickup option.' using errcode = 'QA400';
  end if;
  if now() >= v_order.dispatch_at then
    raise exception 'Pickup changes close when the order leaves the restaurant.' using errcode = 'QA435';
  end if;

  select * into v_checkout from public.checkouts c where c.pool_id = v_order.pool_id;
  if p_alternate_hub_id is not null and (
    p_alternate_hub_id = v_checkout.hub_id
    or not exists (
      select 1 from public.campus_hubs h, public.campus_hubs home
      where h.id = p_alternate_hub_id and home.id = v_checkout.hub_id and h.campus_id = home.campus_id
    )
  ) then
    raise exception 'Choose another hub on this campus.' using errcode = 'QA404';
  end if;

  update public.order_bags b
    set assistance = p_assistance, alternate_hub_id = p_alternate_hub_id
    where b.order_id = p_order_id and b.participant_id = v_bag.participant_id;
  update public.orders o set updated_at = now() where o.id = p_order_id;
  perform quad_private.remember_request(v_user, p_request_id, 'pickup', v_order.pool_id);
  return quad_private.order_response(p_order_id, v_user);
end;
$$;

-- Simulated hub handoff. A wrong code counts an attempt and is returned as an
-- outcome (not raised) so the count persists.
create function public.order_collect(p_order_id uuid, p_code text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_bag public.order_bags%rowtype;
  v_order public.orders%rowtype;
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
  if now() < v_order.arrive_at then
    raise exception 'Your bag has not reached the hub yet.' using errcode = 'QA439';
  end if;
  if v_bag.failed_attempts >= 5 then
    raise exception 'Too many wrong codes. Ask hub staff for help.' using errcode = 'QA438';
  end if;
  if p_code is null or p_code !~ '^[0-9]{6}$' or p_code <> v_bag.pickup_code then
    update public.order_bags b set failed_attempts = b.failed_attempts + 1
      where b.order_id = p_order_id and b.participant_id = v_bag.participant_id;
    return quad_private.order_response(p_order_id, v_user, 'invalid_code');
  end if;

  update public.order_bags b set collected_at = now()
    where b.order_id = p_order_id and b.participant_id = v_bag.participant_id;
  update public.orders o
    set updated_at = now(),
        completed_at = case when not exists (
          select 1 from public.order_bags x where x.order_id = p_order_id and x.collected_at is null
        ) then now() end
    where o.id = p_order_id;
  perform quad_private.remember_request(v_user, p_request_id, 'collect', v_order.pool_id);
  return quad_private.order_response(p_order_id, v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Backfill: pools that locked before this migration get a checkout now.
-- ---------------------------------------------------------------------------

do $$
declare
  v_id uuid;
begin
  for v_id in select p.id from public.pools p where p.status = 'LOCKED' order by p.id loop
    perform quad_private.open_checkout(v_id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema quad_private from public, anon, authenticated;

revoke execute on function
  public.get_checkout(uuid),
  public.checkout_vote(uuid, boolean, integer, uuid),
  public.checkout_share(uuid, text, integer, integer, uuid),
  public.checkout_confirm(uuid, integer, uuid),
  public.checkout_pay(uuid, integer, uuid),
  public.checkout_withdraw(uuid, integer, uuid),
  public.list_orders(),
  public.get_order(uuid),
  public.order_pickup(uuid, text, text, uuid),
  public.order_collect(uuid, text, uuid)
from public, anon;

grant execute on function
  public.get_checkout(uuid),
  public.checkout_vote(uuid, boolean, integer, uuid),
  public.checkout_share(uuid, text, integer, integer, uuid),
  public.checkout_confirm(uuid, integer, uuid),
  public.checkout_pay(uuid, integer, uuid),
  public.checkout_withdraw(uuid, integer, uuid),
  public.list_orders(),
  public.get_order(uuid),
  public.order_pickup(uuid, text, text, uuid),
  public.order_collect(uuid, text, uuid)
to authenticated;
