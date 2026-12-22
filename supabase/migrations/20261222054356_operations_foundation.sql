-- Operations foundation (issues #13–#16): server-controlled roles, audit
-- history, request idempotency, feature flags and campus operational
-- settings. Later migrations build Zero-Wait, routines, social, pickup and
-- vendor features on these helpers.
--
-- Roles come only from quad_private.role_assignments, which no client role can
-- read or write. user_metadata and app_metadata are never consulted here.
-- Each assignment is scoped to a campus; staff also to a hub and vendors to a
-- restaurant on that campus.
--
-- New errors (mapped in src/lib/operations/errors.ts):
--   QA403 forbidden          QA450 unknown_entity     QA433 request_conflict
-- Earlier codes keep their meaning.

-- ---------------------------------------------------------------------------
-- Campus operational settings
-- ---------------------------------------------------------------------------

alter table public.campuses
  add column city text not null default '' check (length(city) <= 120),
  add column status text not null default 'active' check (status in ('active', 'onboarding', 'paused')),
  add column version integer not null default 1 check (version > 0),
  add column updated_at timestamptz not null default now();

alter table public.campus_hubs
  add column status text not null default 'open' check (status in ('open', 'paused', 'closed')),
  add column accessible boolean not null default true,
  add column bag_capacity integer not null default 40 check (bag_capacity between 1 and 1000),
  add column version integer not null default 1 check (version > 0),
  add column updated_at timestamptz not null default now();

alter table public.restaurants
  add column status text not null default 'live' check (status in ('live', 'paused', 'offboarded')),
  add column prep_minutes integer not null default 15 check (prep_minutes between 1 and 180),
  add column version integer not null default 1 check (version > 0),
  add column updated_at timestamptz not null default now();

alter table public.menu_items
  add column version integer not null default 1 check (version > 0),
  add column updated_at timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------

create table quad_private.role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'ambassador', 'moderator', 'staff', 'vendor')),
  campus_id public.public_id not null references public.campuses (id),
  hub_id public.public_id,
  restaurant_id public.public_id,
  created_at timestamptz not null default now(),
  check ((role = 'staff') = (hub_id is not null)),
  check ((role = 'vendor') = (restaurant_id is not null)),
  -- A scoped hub or restaurant must belong to the assignment's campus.
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id) on delete cascade,
  foreign key (campus_id, restaurant_id) references public.restaurants (campus_id, id) on delete cascade
);

create unique index role_assignments_unique_idx on quad_private.role_assignments
  (user_id, role, campus_id, coalesce(hub_id::text, ''), coalesce(restaurant_id::text, ''));
create index role_assignments_campus_role_idx on quad_private.role_assignments (campus_id, role);

create function quad_private.has_role(p_user uuid, p_role text, p_campus text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from quad_private.role_assignments r
    where r.user_id = p_user and r.role = p_role and r.campus_id = p_campus
  )
$$;

create function quad_private.is_admin_anywhere(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from quad_private.role_assignments r where r.user_id = p_user and r.role = 'admin')
$$;

-- Campuses where the user holds any of the given roles.
create function quad_private.role_campuses(p_user uuid, p_roles text[])
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(distinct r.campus_id::text order by r.campus_id::text), '{}')
  from quad_private.role_assignments r
  where r.user_id = p_user and r.role = any (p_roles)
$$;

-- Hub staff assigned to the hub, or an admin of its campus.
create function quad_private.can_staff_hub(p_user uuid, p_hub text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from quad_private.role_assignments r
    join public.campus_hubs h on h.id = p_hub
    where r.user_id = p_user
      and ((r.role = 'staff' and r.hub_id = p_hub) or (r.role = 'admin' and r.campus_id = h.campus_id))
  )
$$;

-- A vendor of the restaurant, or an admin of its campus.
create function quad_private.can_vend(p_user uuid, p_restaurant text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from quad_private.role_assignments r
    join public.restaurants x on x.id = p_restaurant
    where r.user_id = p_user
      and ((r.role = 'vendor' and r.restaurant_id = p_restaurant) or (r.role = 'admin' and r.campus_id = x.campus_id))
  )
$$;

-- Raises unless signed in and holding one of the roles on the campus.
create function quad_private.require_role(p_user uuid, p_roles text[], p_campus text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if not exists (
    select 1 from quad_private.role_assignments r
    where r.user_id = p_user and r.role = any (p_roles) and r.campus_id = p_campus
  ) then
    raise exception 'You do not have access to this.' using errcode = 'QA403';
  end if;
end;
$$;

-- The role label recorded in audit history for an actor on a campus.
create function quad_private.actor_label(p_user uuid, p_campus text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select r.role from quad_private.role_assignments r
    where r.user_id = p_user and (p_campus is null or r.campus_id = p_campus)
    order by array_position(array['admin', 'moderator', 'ambassador', 'vendor', 'staff'], r.role)
    limit 1
  ), case when p_user is null then 'system' else 'student' end)
$$;

-- Roles and scope for GET /api/session. Never returns other users' data.
create function public.my_roles()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(distinct r.role order by r.role) from quad_private.role_assignments r where r.user_id = auth.uid()
    ), '[]'::jsonb),
    'campusIds', coalesce((
      select jsonb_agg(distinct r.campus_id order by r.campus_id) from quad_private.role_assignments r where r.user_id = auth.uid()
    ), '[]'::jsonb),
    'hubIds', coalesce((
      select jsonb_agg(distinct h.id order by h.id)
      from quad_private.role_assignments r
      join public.campus_hubs h on h.id = r.hub_id or (r.role in ('admin', 'ambassador') and h.campus_id = r.campus_id)
      where r.user_id = auth.uid()
    ), '[]'::jsonb),
    'restaurantIds', coalesce((
      select jsonb_agg(distinct x.id order by x.id)
      from quad_private.role_assignments r
      join public.restaurants x on x.id = r.restaurant_id or (r.role = 'admin' and x.campus_id = r.campus_id)
      where r.user_id = auth.uid()
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------------
-- Audit history. Callers must never pass pickup codes, payment references or
-- free-text personal data in before/after.
-- ---------------------------------------------------------------------------

create table quad_private.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text not null,
  campus_id text,
  entity text not null,
  entity_id text not null,
  action text not null,
  before jsonb,
  after jsonb
);

create index audit_log_campus_at_idx on quad_private.audit_log (campus_id, at desc);
create index audit_log_entity_idx on quad_private.audit_log (entity_id, at desc);

create function quad_private.audit(
  p_actor uuid, p_campus text, p_entity text, p_entity_id text, p_action text, p_before jsonb, p_after jsonb
)
returns void
language sql
set search_path = ''
as $$
  insert into quad_private.audit_log (actor_id, actor_role, campus_id, entity, entity_id, action, before, after)
  values (p_actor, quad_private.actor_label(p_actor, p_campus), p_campus, p_entity, p_entity_id, p_action, p_before, p_after)
$$;

-- ---------------------------------------------------------------------------
-- Request idempotency for operations, scheduling and social mutations. A
-- retry with the same request ID returns the current state of the same
-- target; reusing an ID for a different action is rejected.
-- ---------------------------------------------------------------------------

create table quad_private.ops_requests (
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  kind text not null,
  target text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create index ops_requests_created_idx on quad_private.ops_requests (created_at);

-- The target recorded for this request, or null when it is new.
create function quad_private.request_target(p_user uuid, p_request_id uuid, p_kind text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_row quad_private.ops_requests%rowtype;
begin
  if p_request_id is null then
    raise exception 'A request ID is required.' using errcode = 'QA400';
  end if;
  select * into v_row from quad_private.ops_requests r where r.user_id = p_user and r.request_id = p_request_id;
  if not found then
    return null;
  end if;
  if v_row.kind <> p_kind then
    raise exception 'Request ID already used for another action.' using errcode = 'QA433';
  end if;
  return v_row.target;
end;
$$;

-- True when this request was already applied to this target.
create function quad_private.seen_ops_request(p_user uuid, p_request_id uuid, p_kind text, p_target text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_target text := quad_private.request_target(p_user, p_request_id, p_kind);
begin
  if v_target is null then
    return false;
  end if;
  if v_target <> p_target then
    raise exception 'Request ID already used for another action.' using errcode = 'QA433';
  end if;
  return true;
end;
$$;

create function quad_private.mark_ops_request(p_user uuid, p_request_id uuid, p_kind text, p_target text)
returns void
language sql
set search_path = ''
as $$
  insert into quad_private.ops_requests (user_id, request_id, kind, target)
  values (p_user, p_request_id, p_kind, p_target)
  on conflict (user_id, request_id) do nothing
$$;

-- ---------------------------------------------------------------------------
-- Feature flags, per campus. A missing row means off.
-- ---------------------------------------------------------------------------

create table public.feature_flags (
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  key text not null check (key in ('social_discovery', 'zero_wait', 'routines', 'food_guide_live', 'staff_pickup')),
  description text not null default '' check (length(description) <= 240),
  status text not null default 'off' check (status in ('on', 'off')),
  rollout_percent integer not null default 100 check (rollout_percent between 0 and 100),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  primary key (campus_id, key)
);

-- Deterministic per-user rollout: the same student always lands on the same side.
create function quad_private.flag_on(p_campus text, p_key text, p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select f.status = 'on' and (
      f.rollout_percent = 100
      or (p_user is not null and mod(abs(hashtextextended(p_user::text || ':' || p_key, 0)), 100) < f.rollout_percent)
    )
    from public.feature_flags f where f.campus_id = p_campus and f.key = p_key
  ), false)
$$;

-- ---------------------------------------------------------------------------
-- Fee rules, incidents, hub feedback and ambassador onboarding
-- ---------------------------------------------------------------------------

-- Versioned delivery-fee configuration. Quotes keep using the illustrative
-- schedule in src/lib/pricing until a rule is wired into pricing; confirmed
-- quotes are snapshots and never change when a rule changes.
create table public.fee_rules (
  id uuid primary key default gen_random_uuid(),
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  schedule_paise integer[] not null check (
    array_length(schedule_paise, 1) = 4
    and schedule_paise[1] between 0 and 20000
    and schedule_paise[2] between 0 and schedule_paise[1]
    and schedule_paise[3] between 0 and schedule_paise[2]
    and schedule_paise[4] between 0 and schedule_paise[3]
  ),
  effective_from timestamptz not null,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- At most one active rule per campus.
create unique index fee_rules_one_active_idx on public.fee_rules (campus_id) where status = 'active';

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  hub_id public.public_id not null,
  title text not null check (length(title) between 3 and 160),
  severity text not null check (severity in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'investigating', 'resolved')),
  source text not null check (source in ('admin', 'ambassador', 'staff', 'vendor')),
  created_by uuid references auth.users (id) on delete set null,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id)
);

create index incidents_campus_created_idx on public.incidents (campus_id, created_at desc);

create table public.hub_feedback (
  id uuid primary key default gen_random_uuid(),
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  hub_id public.public_id not null,
  category text not null check (category in ('signage', 'wait', 'accessibility', 'cleanliness', 'other')),
  rating integer not null check (rating between 1 and 5),
  note text not null default '' check (length(note) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id)
);

create index hub_feedback_campus_idx on public.hub_feedback (campus_id, created_at desc);

create table public.onboarding_tasks (
  id public.public_id primary key,
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  label text not null check (length(label) between 1 and 120),
  detail text not null default '' check (length(detail) <= 400),
  done boolean not null default false,
  sort_order integer not null default 0,
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create index onboarding_tasks_campus_idx on public.onboarding_tasks (campus_id, sort_order);

-- ---------------------------------------------------------------------------
-- Access: these tables are reachable only through security-definer functions.
-- ---------------------------------------------------------------------------

alter table public.feature_flags enable row level security;
alter table public.fee_rules enable row level security;
alter table public.incidents enable row level security;
alter table public.hub_feedback enable row level security;
alter table public.onboarding_tasks enable row level security;

revoke all on table public.feature_flags, public.fee_rules, public.incidents, public.hub_feedback, public.onboarding_tasks
  from anon, authenticated;

revoke all on all tables in schema quad_private from anon, authenticated;
revoke execute on all functions in schema quad_private from public, anon, authenticated;

revoke execute on function public.my_roles() from public, anon;
grant execute on function public.my_roles() to authenticated;
