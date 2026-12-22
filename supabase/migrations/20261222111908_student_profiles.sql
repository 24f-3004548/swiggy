-- Student profile and appearance preferences.
--
-- Profile identity (display name, avatar, language, theme, notification
-- toggles) is separate from operational roles: there is no role field here,
-- and roles still come only from quad_private.role_assignments. Display
-- names that imitate an official role or organisation are rejected.
--
-- Campus, hub, dietary and budget stay in user_preferences; get_profile and
-- update_profile read and write both, and every update is partial (fields
-- that are not sent are unchanged). Notification toggles are honoured when
-- in-app notifications are created. Owner-only throughout.

create table public.student_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (
    display_name is null or (
      length(display_name) between 1 and 40
      and display_name = btrim(display_name)
      and display_name !~ '[[:digit:][:cntrl:]<>@#$%^&*()_+=\[\]{}|\\/:;"!?,~`]'
      and display_name !~* '(^|[^[:alpha:]])(admin|administrator|moderator|staff|vendor|official|support|swiggy|tiss|quad)([^[:alpha:]]|$)'
    )
  ),
  avatar_id text check (avatar_id ~ '^avatar-([0-9]|1[01])$'),
  language text not null default 'en' check (language in ('en', 'hi', 'hinglish')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  notify_reservations boolean not null default true,
  notify_orders boolean not null default true,
  notify_routines boolean not null default true,
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

alter table public.student_profiles enable row level security;
revoke all on table public.student_profiles from anon, authenticated;
grant select on table public.student_profiles to authenticated;
create policy "Students read own profile" on public.student_profiles
  for select to authenticated using ((select auth.uid()) = user_id);

create function quad_private.profile_json(p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'displayName', sp.display_name,
    'avatarId', sp.avatar_id,
    'institutionId', c.institution_id,
    'campusId', up.campus_id,
    'hubId', up.hub_id,
    'dietary', up.dietary,
    'budgetPaise', up.budget_paise,
    'language', coalesce(sp.language, 'en'),
    'theme', coalesce(sp.theme, 'system'),
    'notifications', jsonb_build_object(
      'reservationUpdates', coalesce(sp.notify_reservations, true),
      'orderUpdates', coalesce(sp.notify_orders, true),
      'routineReminders', coalesce(sp.notify_routines, true)
    ),
    'version', coalesce(sp.version, 0),
    'updatedAt', quad_private.iso(greatest(sp.updated_at, up.updated_at))
  )
  from (select p_user as user_id) me
  left join public.student_profiles sp on sp.user_id = me.user_id
  left join public.user_preferences up on up.user_id = me.user_id
  left join public.campuses c on c.id = up.campus_id
$$;

create function public.get_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  return quad_private.profile_json(auth.uid());
end;
$$;

-- Partial update. p_version is the version from get_profile (0 before the
-- first save). Keys outside the editable set are rejected.
create function public.update_profile(p_patch jsonb, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_current integer;
  v_hub text;
  v_campus text;
  v_existing public.user_preferences%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('profile:' || v_user::text, 0));
  if quad_private.seen_ops_request(v_user, p_request_id, 'profile_update', v_user::text) then
    return quad_private.profile_json(v_user);
  end if;
  select coalesce((select sp.version from public.student_profiles sp where sp.user_id = v_user), 0) into v_current;
  if p_version is null or p_version <> v_current then
    raise exception 'Your profile changed elsewhere. Review the latest and try again.' using errcode = 'QA409';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb
     or (p_patch - 'displayName' - 'avatarId' - 'campusId' - 'hubId' - 'dietary' - 'budgetPaise'
                 - 'language' - 'theme' - 'notifications') <> '{}'::jsonb
     or (p_patch ? 'notifications' and (
          jsonb_typeof(p_patch -> 'notifications') <> 'object'
          or ((p_patch -> 'notifications') - 'reservationUpdates' - 'orderUpdates' - 'routineReminders') <> '{}'::jsonb
          or exists (select 1 from jsonb_each(p_patch -> 'notifications') e where jsonb_typeof(e.value) <> 'boolean'))) then
    raise exception 'That change is not valid.' using errcode = 'QA400';
  end if;

  begin
    insert into public.student_profiles (user_id) values (v_user) on conflict (user_id) do nothing;
    update public.student_profiles sp set
      display_name = case when p_patch ? 'displayName' then nullif(btrim(p_patch ->> 'displayName'), '') else sp.display_name end,
      avatar_id = case when p_patch ? 'avatarId' then p_patch ->> 'avatarId' else sp.avatar_id end,
      language = case when p_patch ? 'language' then p_patch ->> 'language' else sp.language end,
      theme = case when p_patch ? 'theme' then p_patch ->> 'theme' else sp.theme end,
      notify_reservations = coalesce((p_patch -> 'notifications' ->> 'reservationUpdates')::boolean, sp.notify_reservations),
      notify_orders = coalesce((p_patch -> 'notifications' ->> 'orderUpdates')::boolean, sp.notify_orders),
      notify_routines = coalesce((p_patch -> 'notifications' ->> 'routineReminders')::boolean, sp.notify_routines),
      version = sp.version + case when v_current = 0 then 0 else 1 end,
      updated_at = now()
    where sp.user_id = v_user;

    if p_patch ? 'campusId' or p_patch ? 'hubId' or p_patch ? 'dietary' or p_patch ? 'budgetPaise' then
      select * into v_existing from public.user_preferences up where up.user_id = v_user for update;
      v_hub := coalesce(p_patch ->> 'hubId', v_existing.hub_id);
      select h.campus_id into v_campus from public.campus_hubs h where h.id = v_hub;
      if v_campus is null or (p_patch ? 'campusId' and p_patch ->> 'campusId' <> v_campus) then
        raise exception 'Choose a pickup hub on that campus.' using errcode = 'QA404';
      end if;
      insert into public.user_preferences (user_id, campus_id, hub_id, dietary, budget_paise, updated_at)
        values (
          v_user, v_campus, v_hub,
          case when p_patch ? 'dietary' then p_patch ->> 'dietary' else v_existing.dietary end,
          case when p_patch ? 'budgetPaise' then (p_patch ->> 'budgetPaise')::integer else v_existing.budget_paise end,
          now()
        )
        on conflict (user_id) do update set
          campus_id = excluded.campus_id, hub_id = excluded.hub_id, dietary = excluded.dietary,
          budget_paise = excluded.budget_paise, updated_at = now();
    end if;
  exception
    when check_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'That change is not valid.' using errcode = 'QA400';
  end;

  perform quad_private.mark_ops_request(v_user, p_request_id, 'profile_update', v_user::text);
  return quad_private.profile_json(v_user);
end;
$$;

-- Appearance sync from PUT /api/preferences: last write wins; null leaves a value unchanged.
create function public.set_appearance(p_language text, p_theme text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if (p_language is not null and p_language not in ('en', 'hi', 'hinglish'))
     or (p_theme is not null and p_theme not in ('light', 'dark', 'system')) then
    raise exception 'That preference is not valid.' using errcode = 'QA400';
  end if;
  insert into public.student_profiles (user_id, language, theme)
    values (auth.uid(), coalesce(p_language, 'en'), coalesce(p_theme, 'system'))
    on conflict (user_id) do update set
      language = coalesce(p_language, public.student_profiles.language),
      theme = coalesce(p_theme, public.student_profiles.theme),
      version = public.student_profiles.version + 1,
      updated_at = now();
end;
$$;

-- Honour notification toggles. Proposed reservation changes still appear on
-- the reservation itself; only the inbox entry is skipped.
create or replace function quad_private.notify(
  p_user uuid, p_kind text, p_title text, p_body text, p_href text, p_dedupe text
)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body, href, dedupe_key)
  select p_user, p_kind, p_title, p_body, p_href, p_dedupe
  where coalesce((
    select case p_kind
      when 'routine_reminder' then sp.notify_routines
      when 'order_adjustment' then sp.notify_orders
      else sp.notify_reservations
    end
    from public.student_profiles sp where sp.user_id = p_user
  ), true)
  on conflict (user_id, dedupe_key) do nothing
$$;

select quad_private.patch_function(
  'quad_private.process_reminders(uuid)',
  'where now() >= due.at - make_interval(mins => r.reminder_minutes) and now() < due.at',
  'where now() >= due.at - make_interval(mins => r.reminder_minutes) and now() < due.at
      and coalesce((select sp.notify_routines from public.student_profiles sp where sp.user_id = due.user_id), true)'
);

revoke execute on all functions in schema quad_private from public, anon, authenticated;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['get_profile()', 'update_profile(jsonb, integer, uuid)', 'set_appearance(text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', v_fn);
    execute format('grant execute on function public.%s to authenticated', v_fn);
  end loop;
end;
$$;
