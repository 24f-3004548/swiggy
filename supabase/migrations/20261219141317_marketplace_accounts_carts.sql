-- Round 2: campus catalog, account preferences and private carts.
--
-- Catalog rows use stable public text IDs shared with the demo catalog in
-- src/lib/marketplace/demo-catalog.ts. Money is integer paise. Carts store
-- item IDs and quantities only; prices always come from menu_items.

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------

create domain public.public_id as text
  check (value ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(value) <= 64);

create table public.campuses (
  id public.public_id primary key,
  name text not null check (length(name) between 1 and 120),
  simulated boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.campus_hubs (
  id public.public_id primary key,
  campus_id public.public_id not null references public.campuses (id),
  name text not null check (length(name) between 1 and 120),
  location text not null check (length(location) <= 240),
  access text not null check (length(access) <= 240),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (campus_id, id)
);

create table public.restaurants (
  id public.public_id primary key,
  campus_id public.public_id not null references public.campuses (id),
  name text not null check (length(name) between 1 and 120),
  cuisines text[] not null default '{}',
  simulated boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (campus_id, id)
);

create index restaurants_campus_id_idx on public.restaurants (campus_id);

-- A restaurant may only serve hubs on its own campus.
create table public.restaurant_hubs (
  campus_id public.public_id not null,
  restaurant_id public.public_id not null,
  hub_id public.public_id not null,
  primary key (restaurant_id, hub_id),
  foreign key (campus_id, restaurant_id) references public.restaurants (campus_id, id) on delete cascade,
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id) on delete cascade
);

create index restaurant_hubs_hub_id_idx on public.restaurant_hubs (hub_id);
create index restaurant_hubs_campus_restaurant_idx on public.restaurant_hubs (campus_id, restaurant_id);
create index restaurant_hubs_campus_hub_idx on public.restaurant_hubs (campus_id, hub_id);

create table public.menu_items (
  id public.public_id primary key,
  restaurant_id public.public_id not null references public.restaurants (id),
  name text not null check (length(name) between 1 and 120),
  description text not null default '' check (length(description) <= 500),
  dietary text not null
    check (dietary in ('vegetarian', 'eggetarian', 'vegan', 'jain', 'non-vegetarian')),
  spicy boolean not null default false,
  price_paise integer not null check (price_paise >= 0),
  packaging_paise integer not null default 0 check (packaging_paise >= 0),
  tax_paise integer not null default 0 check (tax_paise >= 0),
  available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index menu_items_restaurant_id_idx on public.menu_items (restaurant_id);

-- ---------------------------------------------------------------------------
-- Student-owned rows
-- ---------------------------------------------------------------------------

create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  campus_id public.public_id not null,
  hub_id public.public_id not null,
  dietary text check (dietary in ('vegetarian', 'eggetarian', 'vegan', 'jain')),
  budget_paise integer check (budget_paise > 0 and budget_paise <= 1000000),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id)
);

create index user_preferences_campus_hub_idx on public.user_preferences (campus_id, hub_id);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  hub_id public.public_id not null references public.campus_hubs (id),
  restaurant_id public.public_id references public.restaurants (id),
  version integer not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, hub_id)
);

create index carts_hub_id_idx on public.carts (hub_id);
create index carts_restaurant_id_idx on public.carts (restaurant_id);

create table public.cart_items (
  cart_id uuid not null references public.carts (id) on delete cascade,
  item_id public.public_id not null references public.menu_items (id),
  quantity integer not null check (quantity between 1 and 20),
  primary key (cart_id, item_id)
);

create index cart_items_item_id_idx on public.cart_items (item_id);

-- ---------------------------------------------------------------------------
-- Access control
--
-- Remove the default broad grants, then add back only what each role needs.
-- Catalog: signed-in students may read. Preferences: owner read and write.
-- Carts: owner read only; every write goes through public.replace_cart.
-- ---------------------------------------------------------------------------

revoke all on table
  public.campuses, public.campus_hubs, public.restaurants, public.restaurant_hubs,
  public.menu_items, public.user_preferences, public.carts, public.cart_items
from anon, authenticated;

alter table public.campuses enable row level security;
alter table public.campus_hubs enable row level security;
alter table public.restaurants enable row level security;
alter table public.restaurant_hubs enable row level security;
alter table public.menu_items enable row level security;
alter table public.user_preferences enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;

grant select on table
  public.campuses, public.campus_hubs, public.restaurants, public.restaurant_hubs, public.menu_items
to authenticated;

create policy "Signed-in students read campuses" on public.campuses
  for select to authenticated using (true);
create policy "Signed-in students read hubs" on public.campus_hubs
  for select to authenticated using (true);
create policy "Signed-in students read restaurants" on public.restaurants
  for select to authenticated using (true);
create policy "Signed-in students read restaurant hubs" on public.restaurant_hubs
  for select to authenticated using (true);
create policy "Signed-in students read menu items" on public.menu_items
  for select to authenticated using (true);

grant select, insert, update, delete on table public.user_preferences to authenticated;

create policy "Students read own preferences" on public.user_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Students insert own preferences" on public.user_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Students update own preferences" on public.user_preferences
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Students delete own preferences" on public.user_preferences
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select on table public.carts, public.cart_items to authenticated;

create policy "Students read own carts" on public.carts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Students read own cart items" on public.cart_items
  for select to authenticated using (
    exists (
      select 1 from public.carts c
      where c.id = cart_id and c.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Cart replacement
--
-- Replaces the caller's complete cart for one hub when p_expected_version
-- matches, then increments the version. Identity comes from auth.uid() only.
-- SECURITY DEFINER because students have no direct write grant on carts; the
-- body validates every line against trusted catalog rows before writing.
--
-- Errors use custom SQLSTATEs that the API maps to response codes:
--   QA401 unauthenticated   QA400 invalid_request   QA404 unknown_hub
--   QA409 stale_version     QA421 unknown_item      QA422 item_unavailable
--   QA423 hub_not_served    QA424 mixed_restaurants
-- ---------------------------------------------------------------------------

create function public.replace_cart(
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

  -- Create the cart on first write, then lock it so concurrent replacements
  -- serialize and the version check is authoritative.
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

revoke execute on function public.replace_cart(text, integer, jsonb) from public, anon;
grant execute on function public.replace_cart(text, integer, jsonb) to authenticated;
