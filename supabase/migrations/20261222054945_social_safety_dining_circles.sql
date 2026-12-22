-- Social safety and moderation (issue #11), DineTogether and Open Seat
-- (issue #10) and Food Circles (issue #12).
--
-- Safety comes first: every discovery read applies the campus flag
-- `social_discovery`, the viewer's own switch, blocks in both directions,
-- moderation restrictions and opt-in visibility. Students are identified to
-- each other only by an opaque social_id and a "First L." label. No member
-- lists, room numbers, precise locations or inferred attributes are stored or
-- returned. Ordering never depends on anything here.
--
-- A student's campus is their saved preference, else the campus of the first
-- hub they browse socially; discovery never crosses campuses.
--
-- Only college and club hosts exist in this release. Student hosting is not
-- enabled (host_kind excludes 'student').
--
-- New errors:
--   QA470 social_disabled   QA471 unknown_event     QA472 event_full
--   QA473 event_closed      QA474 unknown_person    QA475 cannot_block_self
--   QA476 unknown_report_target  QA477 unknown_report  QA478 unknown_circle

-- ---------------------------------------------------------------------------
-- Profiles, settings and blocks
-- ---------------------------------------------------------------------------

create table public.social_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  social_id uuid not null unique default gen_random_uuid(),
  campus_id public.public_id not null references public.campuses (id),
  display_name text not null check (display_name ~ '^[A-Z][a-z]{1,19} [A-Z]\.$' or display_name = 'Student'),
  enabled boolean not null default true,
  discoverable boolean not null default false,
  open_seat_visible boolean not null default false,
  show_in_circles boolean not null default false,
  -- Set by moderators. A restricted person is hidden from discovery and cannot join.
  restricted boolean not null default false,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index social_profiles_campus_idx on public.social_profiles (campus_id);

create table public.social_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index social_blocks_blocked_idx on public.social_blocks (blocked_id);

create function quad_private.blocked_either(p_a uuid, p_b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.social_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a)
  )
$$;

-- "First L." from a sign-up name when it is a plain name; otherwise "Student".
create function quad_private.display_label(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when n.first ~ '^[A-Za-z]{2,20}$' and n.last ~ '^[A-Za-z]'
      then initcap(n.first) || ' ' || upper(left(n.last, 1)) || '.'
    else 'Student'
  end
  from (
    select split_part(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ' ', 1) as first,
           split_part(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ' ', 2) as last
    from auth.users u where u.id = p_user
  ) n
$$;

-- Returns the caller's profile, creating it on first use. p_hub seeds the
-- campus only when the student has no saved campus preference.
create function quad_private.ensure_profile(p_user uuid, p_hub text default null)
returns public.social_profiles
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.social_profiles%rowtype;
  v_campus text;
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  select * into v_profile from public.social_profiles p where p.user_id = p_user;
  if found then
    return v_profile;
  end if;
  select p.campus_id into v_campus from public.user_preferences p where p.user_id = p_user;
  if v_campus is null then
    select h.campus_id into v_campus from public.campus_hubs h where h.id = p_hub;
  end if;
  if v_campus is null then
    raise exception 'Choose your campus hub first.' using errcode = 'QA404';
  end if;
  insert into public.social_profiles (user_id, campus_id, display_name)
    values (p_user, v_campus, quad_private.display_label(p_user))
    on conflict (user_id) do nothing;
  select * into v_profile from public.social_profiles p where p.user_id = p_user;
  return v_profile;
end;
$$;

-- Discovery guard: campus flag, personal switch, restriction, and the hub must
-- be on the viewer's campus.
create function quad_private.enter_discovery(p_user uuid, p_hub text)
returns public.social_profiles
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.social_profiles%rowtype := quad_private.ensure_profile(p_user, p_hub);
begin
  if p_hub is not null and not exists (
    select 1 from public.campus_hubs h where h.id = p_hub and h.campus_id = v_profile.campus_id
  ) then
    raise exception 'That hub does not exist.' using errcode = 'QA404';
  end if;
  if not quad_private.flag_on(v_profile.campus_id, 'social_discovery', p_user) then
    raise exception 'Social features are not available on this campus yet.' using errcode = 'QA470';
  end if;
  if not v_profile.enabled then
    raise exception 'Turn on social features in settings to see this.' using errcode = 'QA470';
  end if;
  return v_profile;
end;
$$;

create function quad_private.settings_json(p_profile public.social_profiles)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', p_profile.enabled,
    'discoverable', p_profile.discoverable,
    'openSeatVisible', p_profile.open_seat_visible,
    'showInCircles', p_profile.show_in_circles,
    'version', p_profile.version
  )
$$;

-- Settings, blocks and reports work even when discovery is off, so a student
-- can always opt out, block or report.
create function public.get_social_settings()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return quad_private.settings_json(quad_private.ensure_profile(auth.uid()));
end;
$$;

create function public.update_social_settings(p_patch jsonb, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.social_profiles%rowtype := quad_private.ensure_profile(v_user);
begin
  select * into v_profile from public.social_profiles p where p.user_id = v_user for update;
  if quad_private.seen_ops_request(v_user, p_request_id, 'social_settings', v_user::text) then
    return quad_private.settings_json(v_profile);
  end if;
  if v_profile.version <> p_version then
    raise exception 'Your settings changed elsewhere. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or (p_patch - 'enabled' - 'discoverable' - 'openSeatVisible' - 'showInCircles') <> '{}'::jsonb
     or exists (select 1 from jsonb_each(p_patch) e where jsonb_typeof(e.value) <> 'boolean') then
    raise exception 'That change is not valid.' using errcode = 'QA400';
  end if;
  update public.social_profiles p set
    enabled = coalesce((p_patch ->> 'enabled')::boolean, p.enabled),
    discoverable = coalesce((p_patch ->> 'discoverable')::boolean, p.discoverable),
    open_seat_visible = coalesce((p_patch ->> 'openSeatVisible')::boolean, p.open_seat_visible),
    show_in_circles = coalesce((p_patch ->> 'showInCircles')::boolean, p.show_in_circles),
    version = p.version + 1,
    updated_at = now()
  where p.user_id = v_user
  returning * into v_profile;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'social_settings', v_user::text);
  return quad_private.settings_json(v_profile);
end;
$$;

create function quad_private.blocks_json(p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('blocks', coalesce((
    select jsonb_agg(jsonb_build_object(
      'socialId', p.social_id, 'displayName', p.display_name, 'blockedAt', quad_private.iso(b.created_at)
    ) order by b.created_at desc)
    from public.social_blocks b
    join public.social_profiles p on p.user_id = b.blocked_id
    where b.blocker_id = p_user
  ), '[]'::jsonb))
$$;

create function public.list_blocks()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.ensure_profile(v_user);
  return quad_private.blocks_json(v_user);
end;
$$;

create function public.block_person(p_social_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_target uuid;
begin
  perform quad_private.ensure_profile(v_user);
  select p.user_id into v_target from public.social_profiles p where p.social_id = p_social_id;
  if v_target is null then
    raise exception 'That person could not be found.' using errcode = 'QA474';
  end if;
  if v_target = v_user then
    raise exception 'You cannot block yourself.' using errcode = 'QA475';
  end if;
  if not quad_private.seen_ops_request(v_user, p_request_id, 'block', p_social_id::text) then
    insert into public.social_blocks (blocker_id, blocked_id) values (v_user, v_target) on conflict do nothing;
    perform quad_private.mark_ops_request(v_user, p_request_id, 'block', p_social_id::text);
  end if;
  return quad_private.blocks_json(v_user);
end;
$$;

create function public.unblock_person(p_social_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.ensure_profile(v_user);
  delete from public.social_blocks b
    using public.social_profiles p
    where p.social_id = p_social_id and b.blocker_id = v_user and b.blocked_id = p.user_id;
  return quad_private.blocks_json(v_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- Venues and DineTogether events
-- ---------------------------------------------------------------------------

create table public.public_venues (
  id public.public_id primary key,
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  hub_id public.public_id not null,
  name text not null check (length(name) between 1 and 120),
  kind text not null check (kind in ('cafe', 'dining_hall', 'restaurant')),
  -- A general area such as "Near Gate 2". Never a room or precise location.
  area text not null check (length(area) between 1 and 80),
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id)
);

create table public.dining_events (
  id public.public_id primary key,
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  hub_id public.public_id not null,
  venue_id public.public_id not null references public.public_venues (id),
  title text not null check (length(title) between 3 and 120),
  description text not null default '' check (length(description) <= 400),
  host_kind text not null check (host_kind in ('college', 'club')),
  host_name text not null check (length(host_name) between 2 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null check (capacity between 2 and 200),
  joined_count integer not null default 0 check (joined_count >= 0 and joined_count <= capacity),
  open_seat boolean not null default true,
  cancelled_at timestamptz,
  hidden boolean not null default false,
  -- Food Circles this event is relevant to.
  circle_ids text[] not null default '{}',
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  foreign key (campus_id, hub_id) references public.campus_hubs (campus_id, id)
);

create index dining_events_hub_starts_idx on public.dining_events (hub_id, starts_at);

create table public.dining_participants (
  event_id public.public_id not null references public.dining_events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index dining_participants_user_idx on public.dining_participants (user_id);

create function quad_private.event_status(p_event public.dining_events)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_event.cancelled_at is not null then 'cancelled'
    when now() >= p_event.ends_at then 'ended'
    when p_event.joined_count >= p_event.capacity then 'full'
    else 'upcoming'
  end
$$;

-- An event as one viewer may see it. Open Seat lists only people who opted in,
-- are not restricted and have no block with the viewer, as "First L.".
create function quad_private.event_json(p_event_id text, p_viewer uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id,
    'hubId', e.hub_id,
    'title', e.title,
    'description', e.description,
    'host', jsonb_build_object('displayName', e.host_name, 'kind', e.host_kind),
    'venue', jsonb_build_object('name', v.name, 'kind', v.kind, 'area', v.area, 'publicVenue', true),
    'startsAt', quad_private.iso(e.starts_at),
    'endsAt', quad_private.iso(e.ends_at),
    'capacity', e.capacity,
    'seatsLeft', greatest(e.capacity - e.joined_count, 0),
    'status', quad_private.event_status(e),
    'joined', exists (select 1 from public.dining_participants dp where dp.event_id = e.id and dp.user_id = p_viewer),
    'openSeat', case when e.open_seat then jsonb_build_object(
      'enabled', coalesce((
        select me.discoverable and me.open_seat_visible from public.social_profiles me where me.user_id = p_viewer
      ), false),
      'attendees', coalesce((
        select jsonb_agg(jsonb_build_object('socialId', p.social_id, 'displayName', p.display_name) order by dp.joined_at, p.social_id)
        from public.dining_participants dp
        join public.social_profiles p on p.user_id = dp.user_id
        where dp.event_id = e.id and dp.user_id <> p_viewer
          and p.discoverable and p.open_seat_visible and p.enabled and not p.restricted
          and not quad_private.blocked_either(p_viewer, dp.user_id)
      ), '[]'::jsonb)
    ) end,
    'version', e.version
  )
  from public.dining_events e
  join public.public_venues v on v.id = e.venue_id
  where e.id = p_event_id
$$;

create function public.list_dining_events(p_hub_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.enter_discovery(v_user, p_hub_id);
  return jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(quad_private.event_json(e.id, v_user) order by e.starts_at, e.id)
      from public.dining_events e
      where e.hub_id = p_hub_id and not e.hidden and e.ends_at > now() and e.starts_at < now() + interval '14 days'
    ), '[]'::jsonb),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

-- Visible event on the viewer's campus, locked for update when asked.
create function quad_private.enter_event(p_user uuid, p_event_id text, p_lock boolean)
returns public.dining_events
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.social_profiles%rowtype := quad_private.enter_discovery(p_user, null);
  v_event public.dining_events%rowtype;
begin
  if p_lock then
    select * into v_event from public.dining_events e where e.id = p_event_id for update;
  else
    select * into v_event from public.dining_events e where e.id = p_event_id;
  end if;
  if not found or v_event.hidden or v_event.campus_id <> v_profile.campus_id then
    raise exception 'That meal could not be found.' using errcode = 'QA471';
  end if;
  return v_event;
end;
$$;

create function public.get_dining_event(p_event_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.enter_event(v_user, p_event_id, false);
  return jsonb_build_object('event', quad_private.event_json(p_event_id, v_user));
end;
$$;

create function public.join_dining_event(p_event_id text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.dining_events%rowtype := quad_private.enter_event(v_user, p_event_id, true);
begin
  if quad_private.seen_ops_request(v_user, p_request_id, 'event_join', p_event_id)
     or exists (select 1 from public.dining_participants dp where dp.event_id = p_event_id and dp.user_id = v_user) then
    return jsonb_build_object('event', quad_private.event_json(p_event_id, v_user));
  end if;
  if (select p.restricted from public.social_profiles p where p.user_id = v_user) then
    raise exception 'You cannot join meals right now. Contact campus support.' using errcode = 'QA403';
  end if;
  if v_event.cancelled_at is not null or now() >= v_event.starts_at then
    raise exception 'This meal is no longer taking sign-ups.' using errcode = 'QA473';
  end if;
  if v_event.joined_count >= v_event.capacity then
    raise exception 'This meal is full.' using errcode = 'QA472';
  end if;
  insert into public.dining_participants (event_id, user_id) values (p_event_id, v_user);
  update public.dining_events e set joined_count = e.joined_count + 1, version = e.version + 1 where e.id = p_event_id;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'event_join', p_event_id);
  return jsonb_build_object('event', quad_private.event_json(p_event_id, v_user));
end;
$$;

-- Leaving is idempotent and allowed until the meal ends.
create function public.leave_dining_event(p_event_id text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_event public.dining_events%rowtype := quad_private.enter_event(v_user, p_event_id, true);
  v_deleted integer;
begin
  if not quad_private.seen_ops_request(v_user, p_request_id, 'event_leave', p_event_id) then
    delete from public.dining_participants dp where dp.event_id = p_event_id and dp.user_id = v_user;
    get diagnostics v_deleted = row_count;
    if v_deleted > 0 then
      update public.dining_events e set joined_count = e.joined_count - 1, version = e.version + 1 where e.id = p_event_id;
    end if;
    perform quad_private.mark_ops_request(v_user, p_request_id, 'event_leave', p_event_id);
  end if;
  return jsonb_build_object('event', quad_private.event_json(p_event_id, v_user));
end;
$$;

-- ---------------------------------------------------------------------------
-- Food Circles
-- ---------------------------------------------------------------------------

create table public.circles (
  id public.public_id primary key,
  campus_id public.public_id not null references public.campuses (id) on delete cascade,
  name text not null check (length(name) between 2 and 60),
  description text not null default '' check (length(description) <= 240),
  -- Restaurants whose open pools are relevant to this circle.
  restaurant_ids text[] not null default '{}',
  -- Suggested routine templates: [{preset, title, detail, time, weekdays}]. Never members' routines.
  routine_templates jsonb not null default '[]' check (jsonb_typeof(routine_templates) = 'array'),
  hidden_by_moderation boolean not null default false,
  sort_order integer not null default 0
);

create table public.circle_members (
  circle_id public.public_id not null references public.circles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);

create index circle_members_user_idx on public.circle_members (user_id);

create table public.circle_hidden (
  circle_id public.public_id not null references public.circles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (circle_id, user_id)
);

-- Counts only members who chose to be counted. Null below 3; rounded down to
-- a multiple of 5 above 20 so single joins cannot be inferred.
create function quad_private.circle_count(p_circle text)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when n < 3 then null when n > 20 then n - mod(n, 5) else n end
  from (
    select count(*)::int as n
    from public.circle_members m
    join public.social_profiles p on p.user_id = m.user_id
    where m.circle_id = p_circle and p.discoverable and p.show_in_circles and p.enabled and not p.restricted
  ) c
$$;

create function quad_private.circle_json(p_circle text, p_viewer uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id,
    'name', c.name,
    'description', c.description,
    'memberCount', quad_private.circle_count(c.id),
    'joined', exists (select 1 from public.circle_members m where m.circle_id = c.id and m.user_id = p_viewer),
    'hidden', exists (select 1 from public.circle_hidden h where h.circle_id = c.id and h.user_id = p_viewer)
  )
  from public.circles c where c.id = p_circle
$$;

-- Public listings at the hub that match the circle. No member data.
create function quad_private.circle_detail(p_circle text, p_viewer uuid, p_hub text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'circle', quad_private.circle_json(c.id, p_viewer),
    'related', jsonb_build_object(
      'pools', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'title', x.name || ' pool',
          'detail', p.participants || ' of ' || p.capacity || ' joined',
          'startsAt', quad_private.iso(p.closes_at), 'href', '/pools/' || p.id::text
        ) order by p.closes_at)
        from public.pools p join public.restaurants x on x.id = p.restaurant_id
        where p.hub_id = p_hub and p.status = 'OPEN' and p.closes_at > now() and p.restaurant_id = any (c.restaurant_ids)
      ), '[]'::jsonb),
      'routines', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id || ':' || (t ->> 'preset'), 'title', t ->> 'title', 'detail', t ->> 'detail', 'startsAt', null,
          'href', '/routines?preset=' || (t ->> 'preset') || '&time=' || (t ->> 'time')
        ))
        from jsonb_array_elements(c.routine_templates) t
      ), '[]'::jsonb),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', e.id, 'title', e.title, 'detail', v.name, 'startsAt', quad_private.iso(e.starts_at),
          'href', '/dine-together/' || e.id
        ) order by e.starts_at)
        from public.dining_events e join public.public_venues v on v.id = e.venue_id
        where e.hub_id = p_hub and c.id = any (e.circle_ids) and not e.hidden
          and e.cancelled_at is null and e.ends_at > now()
      ), '[]'::jsonb)
    )
  )
  from public.circles c where c.id = p_circle
$$;

create function public.list_circles(p_hub_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.social_profiles%rowtype := quad_private.enter_discovery(v_user, p_hub_id);
begin
  return jsonb_build_object('circles', coalesce((
    select jsonb_agg(quad_private.circle_json(c.id, v_user)
             order by exists (select 1 from public.circle_hidden h where h.circle_id = c.id and h.user_id = v_user),
                      c.sort_order, c.id)
    from public.circles c
    where c.campus_id = v_profile.campus_id and not c.hidden_by_moderation
  ), '[]'::jsonb));
end;
$$;

create function quad_private.enter_circle(p_user uuid, p_circle text, p_hub text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.social_profiles%rowtype := quad_private.enter_discovery(p_user, p_hub);
begin
  if not exists (
    select 1 from public.circles c where c.id = p_circle and c.campus_id = v_profile.campus_id and not c.hidden_by_moderation
  ) then
    raise exception 'That circle could not be found.' using errcode = 'QA478';
  end if;
end;
$$;

create function public.get_circle(p_circle_id text, p_hub_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.enter_circle(v_user, p_circle_id, p_hub_id);
  return quad_private.circle_detail(p_circle_id, v_user, p_hub_id);
end;
$$;

-- p_action: 'join', 'leave', 'hide' or 'show'. Every action is idempotent.
create function public.circle_action(p_circle_id text, p_hub_id text, p_action text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  perform quad_private.enter_circle(v_user, p_circle_id, p_hub_id);
  if p_action not in ('join', 'leave', 'hide', 'show') then
    raise exception 'That action is not valid.' using errcode = 'QA400';
  end if;
  if quad_private.seen_ops_request(v_user, p_request_id, 'circle_' || p_action, p_circle_id) then
    return quad_private.circle_detail(p_circle_id, v_user, p_hub_id);
  end if;
  case p_action
    when 'join' then
      if (select p.restricted from public.social_profiles p where p.user_id = v_user) then
        raise exception 'You cannot join circles right now. Contact campus support.' using errcode = 'QA403';
      end if;
      insert into public.circle_members (circle_id, user_id) values (p_circle_id, v_user) on conflict do nothing;
    when 'leave' then
      delete from public.circle_members m where m.circle_id = p_circle_id and m.user_id = v_user;
    when 'hide' then
      insert into public.circle_hidden (circle_id, user_id) values (p_circle_id, v_user) on conflict do nothing;
    else
      delete from public.circle_hidden h where h.circle_id = p_circle_id and h.user_id = v_user;
  end case;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'circle_' || p_action, p_circle_id);
  return quad_private.circle_detail(p_circle_id, v_user, p_hub_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Reports and moderation
-- ---------------------------------------------------------------------------

create table public.social_reports (
  id uuid primary key default gen_random_uuid(),
  campus_id public.public_id not null references public.campuses (id),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  target_type text not null check (target_type in ('user', 'event', 'circle')),
  target_id text not null check (length(target_id) <= 64),
  -- Resolved account for user reports; never returned to clients.
  target_user_id uuid references auth.users (id) on delete set null,
  category text not null check (category in ('harassment', 'unsafe', 'spam', 'impersonation', 'other')),
  details text not null check (length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved')),
  resolution_note text check (length(resolution_note) <= 1000),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index social_reports_campus_status_idx on public.social_reports (campus_id, status, created_at desc);
create index social_reports_reporter_idx on public.social_reports (reporter_id, created_at desc);

create table public.report_audit (
  id bigint generated always as identity primary key,
  report_id uuid not null references public.social_reports (id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text not null,
  action text not null check (action in ('created', 'status_changed', 'note_updated', 'action_taken')),
  from_status text,
  to_status text,
  note text check (length(note) <= 1000)
);

create index report_audit_report_idx on public.report_audit (report_id, at);

create function public.create_report(
  p_target_type text, p_target_id text, p_category text, p_details text, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.social_profiles%rowtype := quad_private.ensure_profile(v_user);
  v_target text;
  v_campus text;
  v_target_user uuid;
  v_id uuid;
begin
  v_target := quad_private.request_target(v_user, p_request_id, 'report');
  if v_target is null then
    if (select count(*) from public.social_reports r
        where r.reporter_id = v_user and r.created_at > now() - interval '1 hour') >= 10 then
      raise exception 'You have sent several reports recently. Try again later.' using errcode = 'QA429';
    end if;
    if p_category not in ('harassment', 'unsafe', 'spam', 'impersonation', 'other')
       or length(coalesce(p_details, '')) > 1000 then
      raise exception 'That report is not valid.' using errcode = 'QA400';
    end if;
    case p_target_type
      when 'user' then
        select p.user_id, p.campus_id into v_target_user, v_campus from public.social_profiles p
          where p.social_id::text = p_target_id and p.user_id <> v_user;
      when 'event' then
        select e.campus_id into v_campus from public.dining_events e where e.id = p_target_id;
      when 'circle' then
        select c.campus_id into v_campus from public.circles c where c.id = p_target_id;
      else
        raise exception 'That report is not valid.' using errcode = 'QA400';
    end case;
    if v_campus is null or v_campus <> v_profile.campus_id then
      raise exception 'What you reported could not be found.' using errcode = 'QA476';
    end if;
    insert into public.social_reports (campus_id, reporter_id, target_type, target_id, target_user_id, category, details)
      values (v_campus, v_user, p_target_type, p_target_id, v_target_user, p_category, btrim(coalesce(p_details, '')))
      returning id into v_id;
    insert into public.report_audit (report_id, actor_id, actor_role, action, to_status)
      values (v_id, v_user, 'student', 'created', 'open');
    perform quad_private.mark_ops_request(v_user, p_request_id, 'report', v_id::text);
    v_target := v_id::text;
  end if;
  return (
    select jsonb_build_object('id', r.id, 'status', r.status, 'createdAt', quad_private.iso(r.created_at))
    from public.social_reports r where r.id = v_target::uuid and r.reporter_id = v_user
  );
end;
$$;

create function quad_private.report_target_label(p_report public.social_reports)
returns text
language sql
stable
set search_path = ''
as $$
  select case p_report.target_type
    when 'user' then coalesce((select p.display_name from public.social_profiles p where p.user_id = p_report.target_user_id), 'Student')
    when 'event' then coalesce((select e.title from public.dining_events e where e.id = p_report.target_id), 'Removed meal')
    else coalesce((select c.name from public.circles c where c.id = p_report.target_id), 'Removed circle')
  end
$$;

create function quad_private.report_summary(p_report public.social_reports)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_report.id,
    'targetType', p_report.target_type,
    'targetId', p_report.target_id,
    'targetLabel', quad_private.report_target_label(p_report),
    'category', p_report.category,
    'status', p_report.status,
    'createdAt', quad_private.iso(p_report.created_at),
    'updatedAt', quad_private.iso(p_report.updated_at)
  )
$$;

create function quad_private.report_detail(p_report_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select quad_private.report_summary(r) || jsonb_build_object(
    'details', r.details,
    'reporterLabel', 'Student ' || upper(substr(md5(r.reporter_id::text || r.id::text), 1, 4)),
    'resolutionNote', r.resolution_note,
    'version', r.version,
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id::text, 'at', quad_private.iso(a.at),
        'actorLabel', case a.actor_role when 'student' then 'Reporter' else initcap(a.actor_role) end,
        'action', a.action, 'fromStatus', a.from_status, 'toStatus', a.to_status, 'note', a.note
      ) order by a.at, a.id)
      from public.report_audit a where a.report_id = r.id
    ), '[]'::jsonb)
  )
  from public.social_reports r where r.id = p_report_id
$$;

-- Campuses the caller may moderate. Raises for everyone else.
create function quad_private.moderation_campuses(p_user uuid)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.role_campuses(p_user, array['moderator', 'admin']);
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if cardinality(v_campuses) = 0 then
    raise exception 'Moderators only.' using errcode = 'QA403';
  end if;
  return v_campuses;
end;
$$;

create function public.list_reports(p_status text, p_page integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.moderation_campuses(auth.uid());
  v_page integer := greatest(coalesce(p_page, 1), 1);
begin
  if p_status is not null and p_status not in ('open', 'reviewing', 'resolved') then
    raise exception 'That filter is not valid.' using errcode = 'QA400';
  end if;
  return jsonb_build_object(
    'reports', coalesce((
      select jsonb_agg(quad_private.report_summary(r) order by r.created_at desc, r.id)
      from (
        select * from public.social_reports r
        where r.campus_id = any (v_campuses) and (p_status is null or r.status = p_status)
        order by r.created_at desc, r.id
        offset (v_page - 1) * 20 limit 20
      ) r
    ), '[]'::jsonb),
    'page', v_page,
    'pageSize', 20,
    'total', (select count(*) from public.social_reports r
              where r.campus_id = any (v_campuses) and (p_status is null or r.status = p_status))
  );
end;
$$;

-- Reports outside the caller's campuses look like they do not exist.
create function quad_private.enter_report(p_user uuid, p_report_id uuid, p_lock boolean)
returns public.social_reports
language plpgsql
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.moderation_campuses(p_user);
  v_report public.social_reports%rowtype;
begin
  if p_lock then
    select * into v_report from public.social_reports r where r.id = p_report_id for update;
  else
    select * into v_report from public.social_reports r where r.id = p_report_id;
  end if;
  if not found or not (v_report.campus_id = any (v_campuses)) then
    raise exception 'That report could not be found.' using errcode = 'QA477';
  end if;
  return v_report;
end;
$$;

create function public.get_report(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform quad_private.enter_report(auth.uid(), p_report_id, false);
  return quad_private.report_detail(p_report_id);
end;
$$;

create function public.update_report(
  p_report_id uuid, p_status text, p_note text, p_version integer, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_report public.social_reports%rowtype := quad_private.enter_report(v_user, p_report_id, true);
  v_role text := quad_private.actor_label(v_user, v_report.campus_id);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if quad_private.seen_ops_request(v_user, p_request_id, 'report_update', p_report_id::text) then
    return quad_private.report_detail(p_report_id);
  end if;
  if v_report.version <> p_version then
    raise exception 'This report changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if p_status not in ('open', 'reviewing', 'resolved') or length(coalesce(v_note, '')) > 1000 then
    raise exception 'That change is not valid.' using errcode = 'QA400';
  end if;
  if p_status <> v_report.status then
    insert into public.report_audit (report_id, actor_id, actor_role, action, from_status, to_status)
      values (p_report_id, v_user, v_role, 'status_changed', v_report.status, p_status);
  end if;
  if v_note is distinct from v_report.resolution_note then
    insert into public.report_audit (report_id, actor_id, actor_role, action, note)
      values (p_report_id, v_user, v_role, 'note_updated', v_note);
  end if;
  update public.social_reports r
    set status = p_status, resolution_note = v_note, version = r.version + 1, updated_at = now()
    where r.id = p_report_id;
  perform quad_private.audit(v_user, v_report.campus_id, 'report', p_report_id::text, 'update',
    jsonb_build_object('status', v_report.status), jsonb_build_object('status', p_status));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'report_update', p_report_id::text);
  return quad_private.report_detail(p_report_id);
end;
$$;

-- Applies a moderation action to the reported target.
create function public.moderation_action(p_report_id uuid, p_action text, p_note text, p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_report public.social_reports%rowtype := quad_private.enter_report(v_user, p_report_id, true);
  v_note text := btrim(coalesce(p_note, ''));
begin
  if quad_private.seen_ops_request(v_user, p_request_id, 'moderation_action', p_report_id::text) then
    return;
  end if;
  if length(v_note) not between 3 and 1000 then
    raise exception 'Add a short note explaining the action.' using errcode = 'QA400';
  end if;
  case
    when p_action = 'hide_event' and v_report.target_type = 'event' then
      update public.dining_events e set hidden = true, version = e.version + 1
        where e.id = v_report.target_id and e.campus_id = v_report.campus_id;
    when p_action = 'hide_circle' and v_report.target_type = 'circle' then
      update public.circles c set hidden_by_moderation = true
        where c.id = v_report.target_id and c.campus_id = v_report.campus_id;
    when p_action = 'restrict_person' and v_report.target_type = 'user' and v_report.target_user_id is not null then
      update public.social_profiles p set restricted = true, version = p.version + 1, updated_at = now()
        where p.user_id = v_report.target_user_id;
    else
      raise exception 'That action does not match the report.' using errcode = 'QA400';
  end case;
  insert into public.report_audit (report_id, actor_id, actor_role, action, note)
    values (p_report_id, v_user, quad_private.actor_label(v_user, v_report.campus_id), 'action_taken', p_action || ': ' || v_note);
  perform quad_private.audit(v_user, v_report.campus_id, 'report', p_report_id::text, p_action, null,
    jsonb_build_object('targetType', v_report.target_type, 'targetId', case when v_report.target_type = 'user' then null else v_report.target_id end));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'moderation_action', p_report_id::text);
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

alter table public.social_profiles enable row level security;
alter table public.social_blocks enable row level security;
alter table public.public_venues enable row level security;
alter table public.dining_events enable row level security;
alter table public.dining_participants enable row level security;
alter table public.circles enable row level security;
alter table public.circle_members enable row level security;
alter table public.circle_hidden enable row level security;
alter table public.social_reports enable row level security;
alter table public.report_audit enable row level security;

revoke all on table
  public.social_profiles, public.social_blocks, public.public_venues, public.dining_events, public.dining_participants,
  public.circles, public.circle_members, public.circle_hidden, public.social_reports, public.report_audit
from anon, authenticated;

revoke execute on all functions in schema quad_private from public, anon, authenticated;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'get_social_settings()',
    'update_social_settings(jsonb, integer, uuid)',
    'list_blocks()',
    'block_person(uuid, uuid)',
    'unblock_person(uuid)',
    'list_dining_events(text)',
    'get_dining_event(text)',
    'join_dining_event(text, uuid)',
    'leave_dining_event(text, uuid)',
    'list_circles(text)',
    'get_circle(text, text)',
    'circle_action(text, text, text, uuid)',
    'create_report(text, text, text, text, uuid)',
    'list_reports(text, integer)',
    'get_report(uuid)',
    'update_report(uuid, text, text, integer, uuid)',
    'moderation_action(uuid, text, text, uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', v_fn);
    execute format('grant execute on function public.%s to authenticated', v_fn);
  end loop;
end;
$$;
