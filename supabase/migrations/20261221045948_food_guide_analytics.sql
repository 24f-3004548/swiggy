-- Round 5: catalog attributes, Food Guide query and action records, and
-- administrator-only aggregate campus analytics.
--
-- Privacy: raw queries are never stored, only structured intent flags.
-- Analytics returns aggregates only, suppresses small groups, and is callable
-- by administrators (app_metadata.role = 'admin', never user_metadata).
--
-- Errors: QA403 forbidden   QA429 rate_limited   QA441 unknown_query

-- ---------------------------------------------------------------------------
-- Catalog attributes (simulated, labelled in the API)
-- ---------------------------------------------------------------------------

alter table public.menu_items
  add column category text not null default 'Other' check (length(category) between 1 and 40),
  add column filling boolean not null default false,
  add column high_protein boolean not null default false;

-- ---------------------------------------------------------------------------
-- Food Guide records
-- ---------------------------------------------------------------------------

create table public.food_guide_queries (
  id uuid primary key default gen_random_uuid(),
  -- Owner, only so actions can be attributed to their own query. Never reported.
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  hub_id public.public_id not null references public.campus_hubs (id),
  -- Structured filters only; the query text is not stored.
  intent jsonb not null check (jsonb_typeof(intent) = 'object' and pg_column_size(intent) <= 4096),
  result_count integer not null check (result_count between 0 and 50),
  intent_source text not null check (intent_source in ('sarvam', 'rules')),
  fallback boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);

create index food_guide_queries_created_idx on public.food_guide_queries (created_at);
create index food_guide_queries_hub_idx on public.food_guide_queries (hub_id);

create table public.food_guide_events (
  id uuid primary key default gen_random_uuid(),
  query_id uuid not null references public.food_guide_queries (id) on delete cascade,
  action text not null check (action in ('view_meal', 'view_restaurant', 'add_to_cart', 'review_pool', 'join_pool')),
  item_id public.public_id references public.menu_items (id) on delete set null,
  created_at timestamptz not null default now()
);

-- One record per query, action and item, however often the client retries.
create unique index food_guide_events_once
  on public.food_guide_events (query_id, action, coalesce(item_id::text, ''));
create index food_guide_events_item_idx on public.food_guide_events (item_id);
create index food_guide_events_created_idx on public.food_guide_events (created_at);

revoke all on table public.food_guide_queries, public.food_guide_events from anon, authenticated;
alter table public.food_guide_queries enable row level security;
alter table public.food_guide_events enable row level security;

create function public.record_guide_query(
  p_request_id uuid,
  p_hub_id text,
  p_intent jsonb,
  p_result_count integer,
  p_intent_source text,
  p_fallback boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to record searches.' using errcode = 'QA401';
  end if;
  if p_request_id is null or p_intent is null or p_result_count is null or p_fallback is null then
    raise exception 'Invalid search record.' using errcode = 'QA400';
  end if;
  if not exists (select 1 from public.campus_hubs h where h.id = p_hub_id) then
    raise exception 'Unknown hub.' using errcode = 'QA404';
  end if;

  select q.id into v_id from public.food_guide_queries q
    where q.user_id = v_user and q.request_id = p_request_id;
  if found then
    return v_id;
  end if;

  -- Bounded per student, in case the function is called directly.
  if (select count(*) from public.food_guide_queries q
        where q.user_id = v_user and q.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many searches. Wait a moment.' using errcode = 'QA429';
  end if;

  insert into public.food_guide_queries (user_id, request_id, hub_id, intent, result_count, intent_source, fallback)
    values (v_user, p_request_id, p_hub_id, p_intent, p_result_count, p_intent_source, p_fallback)
    on conflict (user_id, request_id) do nothing
    returning id into v_id;
  if v_id is null then
    select q.id into v_id from public.food_guide_queries q
      where q.user_id = v_user and q.request_id = p_request_id;
  end if;
  return v_id;
end;
$$;

create function public.record_guide_event(p_query_id uuid, p_action text, p_item_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to record actions.' using errcode = 'QA401';
  end if;
  if p_action is null
     or p_action not in ('view_meal', 'view_restaurant', 'add_to_cart', 'review_pool', 'join_pool')
     or (p_item_id is not null and not exists (select 1 from public.menu_items m where m.id = p_item_id)) then
    raise exception 'Invalid action.' using errcode = 'QA400';
  end if;
  if not exists (
    select 1 from public.food_guide_queries q where q.id = p_query_id and q.user_id = v_user
  ) then
    raise exception 'Unknown search.' using errcode = 'QA441';
  end if;
  insert into public.food_guide_events (query_id, action, item_id)
    values (p_query_id, p_action, p_item_id)
    on conflict do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Aggregate analytics (administrators only)
--
-- Every value is aggregated server-side. Pools and checkouts use their
-- effective status, so deadlines that passed without a read still count.
-- Orders are unique per pool and bags per participant, so retries and
-- duplicate payments cannot inflate counts. Definitions live in
-- src/lib/analytics/definitions.ts.
-- ---------------------------------------------------------------------------

create function public.campus_analytics(p_range text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_days integer;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in to view analytics.' using errcode = 'QA401';
  end if;
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Administrators only.' using errcode = 'QA403';
  end if;
  v_start := case p_range
    when '7d' then date_trunc('day', now()) - interval '6 days'
    when '30d' then date_trunc('day', now()) - interval '29 days'
    when 'all' then '-infinity'::timestamptz
  end;
  if v_start is null then
    raise exception 'Choose 7d, 30d or all.' using errcode = 'QA400';
  end if;
  v_days := case p_range when '7d' then 7 when '30d' then 30 else 30 end;

  with
  pool_states as (
    select p.*,
      case when p.status = 'OPEN' and p.closes_at <= now()
           then case when p.participants >= 2 then 'LOCKED' else 'EXPIRED' end
           else p.status end as effective
    from public.pools p where p.created_at >= v_start
  ),
  checkout_states as (
    select c.*,
      case when c.status in ('AWAITING_CONFIRMATION', 'AWAITING_PAYMENT') and c.confirm_deadline <= now()
           then 'CANCELLED' else c.status end as effective
    from public.checkouts c where c.created_at >= v_start
  ),
  placed as (
    select o.*, c.restaurant_id, c.hub_id,
      (select count(*) from public.order_bags b where b.order_id = o.id) as bags
    from public.orders o join public.checkouts c on c.pool_id = o.pool_id
    where o.created_at >= v_start
  ),
  queries as (select * from public.food_guide_queries q where q.created_at >= v_start),
  events as (select e.* from public.food_guide_events e join queries q on q.id = e.query_id)
  select jsonb_build_object(
    'completedPooledOrders', (select count(*) from public.orders o where o.completed_at >= v_start),
    'consolidatedDeliveries', (select count(*) from public.orders o where o.arrive_at <= now() and o.arrive_at >= v_start),
    'averagePoolSize', (select round(avg(bags), 2) from placed),
    'poolCompletionRate', (
      select round(100.0 * count(*) filter (where effective = 'LOCKED')
        / nullif(count(*) filter (where effective in ('LOCKED', 'EXPIRED', 'CANCELLED')), 0), 1)
      from pool_states),
    'estimatedSavingsPaise', (
      select sum(bags * (4000 - quad_private.delivery_fee_per_student(bags::integer))) from placed),
    'participatingStudents', (
      select count(distinct b.user_id) from public.order_bags b join placed p on p.id = b.order_id),
    'averageFillSeconds', (
      select round(avg(extract(epoch from filled.last_join - filled.created_at)))
      from (
        select ps.created_at, max(m.joined_at) as last_join
        from pool_states ps join public.pool_members m on m.pool_id = ps.id and m.status = 'ACTIVE'
        where ps.effective = 'LOCKED'
        group by ps.id, ps.created_at
      ) filled),
    'foodGuideSearches', (select count(*) from queries),
    'recommendationActions', (select count(*) from events),
    'foodGuideActionRate', (
      select round(100.0 * count(distinct e.query_id) / nullif((select count(*) from queries), 0), 1) from events e),
    'checkoutCompletionRate', (
      select round(100.0 * count(*) filter (where effective = 'CONFIRMED')
        / nullif(count(*) filter (where effective in ('CONFIRMED', 'CANCELLED')), 0), 1)
      from checkout_states),
    'cancellationRate', (
      select round(100.0 * count(*) filter (where effective = 'CANCELLED')
        / nullif(count(*) filter (where effective in ('CONFIRMED', 'CANCELLED')), 0), 1)
      from checkout_states),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'completedOrders', (select count(*) from public.orders o
                             where o.completed_at >= d.day and o.completed_at < d.day + interval '1 day'),
        'guideSearches', (select count(*) from public.food_guide_queries q
                           where q.created_at >= d.day and q.created_at < d.day + interval '1 day'),
        'pools', (select count(*) from public.pools p
                   where p.created_at >= d.day and p.created_at < d.day + interval '1 day')
      ) order by d.day), '[]'::jsonb)
      from generate_series(date_trunc('day', now()) - make_interval(days => v_days - 1),
                           date_trunc('day', now()), interval '1 day') as d (day)),
    'restaurants', (
      select coalesce(jsonb_agg(jsonb_build_object('restaurantId', x.restaurant_id, 'name', r.name, 'orders', x.orders)
               order by x.orders desc, x.restaurant_id), '[]'::jsonb)
      from (select restaurant_id, count(*) as orders from placed group by restaurant_id having count(*) >= 3) x
      join public.restaurants r on r.id = x.restaurant_id),
    'hubs', (
      select coalesce(jsonb_agg(jsonb_build_object('hubId', x.hub_id, 'name', h.name, 'orders', x.orders)
               order by x.orders desc, x.hub_id), '[]'::jsonb)
      from (select hub_id, count(*) as orders from placed group by hub_id having count(*) >= 3) x
      join public.campus_hubs h on h.id = x.hub_id)
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function
  public.record_guide_query(uuid, text, jsonb, integer, text, boolean),
  public.record_guide_event(uuid, text, text),
  public.campus_analytics(text)
from public, anon;

grant execute on function
  public.record_guide_query(uuid, text, jsonb, integer, text, boolean),
  public.record_guide_event(uuid, text, text),
  public.campus_analytics(text)
to authenticated;
