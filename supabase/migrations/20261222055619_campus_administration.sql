-- Campus administration, ambassador tools and operations analytics
-- (issues #13 and #18).
--
-- Admins manage only campuses they are assigned to. Every change is
-- versioned, validated field by field and audited in the same transaction.
-- Ambassadors read and act only on their assigned campus: onboarding tasks,
-- hub feedback and escalations. They cannot change configuration.
--
-- Rows outside the caller's campuses behave as if they do not exist (QA450).

-- ---------------------------------------------------------------------------
-- Row views
-- ---------------------------------------------------------------------------

create function quad_private.admin_row(p_entity text, p_id text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  case p_entity
    when 'campuses' then
      return (select jsonb_build_object(
        'id', c.id, 'version', c.version, 'updatedAt', quad_private.iso(c.updated_at),
        'name', c.name, 'city', c.city, 'status', c.status,
        'hubCount', (select count(*) from public.campus_hubs h where h.campus_id = c.id)
      ) from public.campuses c where c.id = p_id);
    when 'hubs' then
      return (select jsonb_build_object(
        'id', h.id, 'version', h.version, 'updatedAt', quad_private.iso(h.updated_at),
        'campusId', h.campus_id, 'campusName', c.name, 'name', h.name, 'status', h.status,
        'accessible', h.accessible, 'bagCapacity', h.bag_capacity
      ) from public.campus_hubs h join public.campuses c on c.id = h.campus_id where h.id = p_id);
    when 'restaurants' then
      return (select jsonb_build_object(
        'id', r.id, 'version', r.version, 'updatedAt', quad_private.iso(r.updated_at),
        'name', r.name, 'campusName', c.name, 'status', r.status, 'prepMinutes', r.prep_minutes
      ) from public.restaurants r join public.campuses c on c.id = r.campus_id where r.id = p_id);
    when 'fee-rules' then
      return (select jsonb_build_object(
        'id', f.id, 'version', f.version, 'updatedAt', quad_private.iso(f.updated_at),
        'name', f.name, 'campusName', c.name, 'status', f.status,
        'schedulePaise', to_jsonb(f.schedule_paise), 'effectiveFrom', quad_private.iso(f.effective_from)
      ) from public.fee_rules f join public.campuses c on c.id = f.campus_id where f.id::text = p_id);
    when 'flags' then
      return (select jsonb_build_object(
        'id', f.campus_id || ':' || f.key, 'version', f.version, 'updatedAt', quad_private.iso(f.updated_at),
        'key', f.key, 'description', f.description, 'status', f.status,
        'rolloutPercent', f.rollout_percent, 'campusName', c.name
      ) from public.feature_flags f join public.campuses c on c.id = f.campus_id where f.campus_id || ':' || f.key = p_id);
    when 'capacity' then
      return quad_private.capacity_row(p_id::uuid);
    when 'incidents' then
      return (select jsonb_build_object(
        'id', i.id, 'version', i.version, 'updatedAt', quad_private.iso(i.updated_at),
        'title', i.title, 'hubName', h.name, 'severity', i.severity, 'status', i.status,
        'source', i.source, 'createdAt', quad_private.iso(i.created_at)
      ) from public.incidents i join public.campus_hubs h on h.id = i.hub_id where i.id::text = p_id);
    else
      raise exception 'Unknown entity.' using errcode = 'QA400';
  end case;
end;
$$;

-- Ids of an entity's rows on the given campuses.
create function quad_private.admin_ids(p_entity text, p_campuses text[])
returns setof text
language plpgsql
set search_path = ''
as $$
declare
  v_pair record;
begin
  case p_entity
    when 'campuses' then return query select c.id::text from public.campuses c where c.id = any (p_campuses);
    when 'hubs' then return query select h.id::text from public.campus_hubs h where h.campus_id = any (p_campuses);
    when 'restaurants' then return query select r.id::text from public.restaurants r where r.campus_id = any (p_campuses);
    when 'fee-rules' then return query select f.id::text from public.fee_rules f where f.campus_id = any (p_campuses);
    when 'flags' then return query select f.campus_id || ':' || f.key from public.feature_flags f where f.campus_id = any (p_campuses);
    when 'incidents' then
      return query select i.id::text from public.incidents i where i.campus_id = any (p_campuses)
        order by i.created_at desc limit 500;
    when 'capacity' then
      -- Today and tomorrow on the campus calendar.
      for v_pair in
        select rh.restaurant_id, rh.hub_id from public.restaurant_hubs rh where rh.campus_id = any (p_campuses)
      loop
        perform quad_private.ensure_windows(v_pair.restaurant_id, v_pair.hub_id, quad_private.campus_today());
        perform quad_private.ensure_windows(v_pair.restaurant_id, v_pair.hub_id, quad_private.campus_today() + 1);
      end loop;
      return query select w.id::text from public.service_windows w
        where w.campus_id = any (p_campuses) and w.ends_at > now()
          and w.starts_at < quad_private.campus_instant(quad_private.campus_today() + 2, 0);
    else
      raise exception 'Unknown entity.' using errcode = 'QA400';
  end case;
end;
$$;

create function quad_private.admin_campuses(p_user uuid)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.role_campuses(p_user, array['admin']);
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if cardinality(v_campuses) = 0 then
    raise exception 'Campus administrators only.' using errcode = 'QA403';
  end if;
  return v_campuses;
end;
$$;

create function public.admin_list(
  p_entity text, p_q text, p_status text, p_sort text, p_dir text, p_page integer, p_page_size integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.admin_campuses(auth.uid());
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_sort text := coalesce(p_sort, case p_entity when 'capacity' then 'startsAt' when 'incidents' then 'createdAt'
                                                 when 'flags' then 'key' else 'name' end);
  v_desc boolean := coalesce(p_dir, case p_entity when 'incidents' then 'desc' else 'asc' end) = 'desc';
  v_q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if v_sort !~ '^[A-Za-z]{1,30}$' or coalesce(p_dir, 'asc') not in ('asc', 'desc') or length(coalesce(v_q, '')) > 80 then
    raise exception 'That filter is not valid.' using errcode = 'QA400';
  end if;
  return (
    with rows as (
      select quad_private.admin_row(p_entity, i) as r from quad_private.admin_ids(p_entity, v_campuses) i
    ), filtered as (
      select r from rows
      where (p_status is null or r ->> 'status' = p_status)
        and (v_q is null or concat_ws(' ', r ->> 'name', r ->> 'title', r ->> 'key', r ->> 'hubName',
                                      r ->> 'restaurantName', r ->> 'city', r ->> 'campusName') ilike '%' || v_q || '%')
    ), paged as (
      select r from filtered
      order by case when v_desc then r -> v_sort end desc nulls last,
               case when not v_desc then r -> v_sort end asc nulls last,
               r ->> 'id'
      offset (v_page - 1) * v_size limit v_size
    )
    select jsonb_build_object(
      'items', coalesce((select jsonb_agg(r) from paged), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'page', v_page,
      'pageSize', v_size
    )
  );
end;
$$;

-- Applies a validated patch to one row on the caller's campuses.
create function public.admin_update(p_entity text, p_id text, p_patch jsonb, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campuses text[] := quad_private.admin_campuses(v_user);
  v_campus text;
  v_version integer;
  v_before jsonb;
  v_allowed text[];
  v_window public.service_windows%rowtype;
begin
  -- Lock the row and find its campus.
  case p_entity
    when 'campuses' then
      select c.id, c.version into v_campus, v_version from public.campuses c where c.id = p_id for update;
      v_allowed := array['name', 'city', 'status'];
    when 'hubs' then
      select h.campus_id, h.version into v_campus, v_version from public.campus_hubs h where h.id = p_id for update;
      v_allowed := array['name', 'status', 'accessible', 'bagCapacity'];
    when 'restaurants' then
      select r.campus_id, r.version into v_campus, v_version from public.restaurants r where r.id = p_id for update;
      v_allowed := array['status', 'prepMinutes'];
    when 'fee-rules' then
      select f.campus_id, f.version into v_campus, v_version from public.fee_rules f where f.id::text = p_id for update;
      v_allowed := array['name', 'status', 'schedulePaise', 'effectiveFrom'];
    when 'flags' then
      select f.campus_id, f.version into v_campus, v_version from public.feature_flags f
        where f.campus_id || ':' || f.key = p_id for update;
      v_allowed := array['status', 'rolloutPercent'];
    when 'capacity' then
      if p_id !~ '^[0-9a-f-]{36}$' then
        raise exception 'That item could not be found.' using errcode = 'QA450';
      end if;
      select * into v_window from public.service_windows w where w.id = p_id::uuid for update;
      v_campus := v_window.campus_id; v_version := v_window.version;
      v_allowed := array['status', 'prepCapacity', 'riderCapacity'];
    when 'incidents' then
      select i.campus_id, i.version into v_campus, v_version from public.incidents i where i.id::text = p_id for update;
      v_allowed := array['status', 'severity'];
    else
      raise exception 'Unknown entity.' using errcode = 'QA400';
  end case;
  if v_campus is null or not (v_campus = any (v_campuses)) then
    raise exception 'That item could not be found.' using errcode = 'QA450';
  end if;
  if quad_private.seen_ops_request(v_user, p_request_id, 'admin_' || p_entity, p_id) then
    return quad_private.admin_row(p_entity, p_id);
  end if;
  if v_version <> p_version then
    raise exception 'This item changed. Refresh to see the latest.' using errcode = 'QA409';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb
     or exists (select 1 from jsonb_object_keys(p_patch) k where not (k = any (v_allowed))) then
    raise exception 'That change is not valid.' using errcode = 'QA400';
  end if;

  v_before := quad_private.admin_row(p_entity, p_id);
  begin
    case p_entity
      when 'campuses' then
        update public.campuses c set
          name = coalesce(btrim(p_patch ->> 'name'), c.name),
          city = coalesce(btrim(p_patch ->> 'city'), c.city),
          status = coalesce(p_patch ->> 'status', c.status),
          version = c.version + 1, updated_at = now()
        where c.id = p_id;
      when 'hubs' then
        update public.campus_hubs h set
          name = coalesce(btrim(p_patch ->> 'name'), h.name),
          status = coalesce(p_patch ->> 'status', h.status),
          accessible = coalesce((p_patch ->> 'accessible')::boolean, h.accessible),
          bag_capacity = coalesce((p_patch ->> 'bagCapacity')::integer, h.bag_capacity),
          version = h.version + 1, updated_at = now()
        where h.id = p_id;
      when 'restaurants' then
        update public.restaurants r set
          status = coalesce(p_patch ->> 'status', r.status),
          prep_minutes = coalesce((p_patch ->> 'prepMinutes')::integer, r.prep_minutes),
          version = r.version + 1, updated_at = now()
        where r.id = p_id;
      when 'fee-rules' then
        -- Activating a rule retires the campus's current active rule.
        if p_patch ->> 'status' = 'active' then
          update public.fee_rules f set status = 'retired', version = f.version + 1, updated_at = now()
            where f.campus_id = v_campus and f.status = 'active' and f.id::text <> p_id;
        end if;
        update public.fee_rules f set
          name = coalesce(btrim(p_patch ->> 'name'), f.name),
          status = coalesce(p_patch ->> 'status', f.status),
          schedule_paise = coalesce(
            (select array_agg(e::text::integer order by o) from jsonb_array_elements(p_patch -> 'schedulePaise') with ordinality as x (e, o)),
            f.schedule_paise),
          effective_from = coalesce((p_patch ->> 'effectiveFrom')::timestamptz, f.effective_from),
          version = f.version + 1, updated_at = now()
        where f.id::text = p_id;
      when 'flags' then
        update public.feature_flags f set
          status = coalesce(p_patch ->> 'status', f.status),
          rollout_percent = coalesce((p_patch ->> 'rolloutPercent')::integer, f.rollout_percent),
          version = f.version + 1, updated_at = now()
        where f.campus_id || ':' || f.key = p_id;
      when 'capacity' then
        -- Lowering capacity never cancels existing reservations; it only stops new ones.
        update public.service_windows w set
          status = coalesce(p_patch ->> 'status', w.status),
          prep_capacity = coalesce((p_patch ->> 'prepCapacity')::integer, w.prep_capacity),
          rider_capacity = coalesce((p_patch ->> 'riderCapacity')::integer, w.rider_capacity),
          version = w.version + 1, updated_at = now()
        where w.id = p_id::uuid;
      when 'incidents' then
        update public.incidents i set
          status = coalesce(p_patch ->> 'status', i.status),
          severity = coalesce(p_patch ->> 'severity', i.severity),
          version = i.version + 1, updated_at = now()
        where i.id::text = p_id;
    end case;
  exception
    when check_violation or invalid_text_representation or numeric_value_out_of_range
         or invalid_datetime_format or datetime_field_overflow or not_null_violation
         or unique_violation or cannot_coerce or invalid_parameter_value then
      raise exception 'That change is not valid.' using errcode = 'QA400';
  end;

  perform quad_private.audit(v_user, v_campus, p_entity, p_id, 'update', v_before, quad_private.admin_row(p_entity, p_id));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'admin_' || p_entity, p_id);
  return quad_private.admin_row(p_entity, p_id);
end;
$$;

create function public.admin_create_fee_rule(
  p_campus_id text, p_name text, p_schedule jsonb, p_effective_from timestamptz, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campuses text[] := quad_private.admin_campuses(v_user);
  v_campus text := coalesce(p_campus_id, v_campuses[1]);
  v_target text := quad_private.request_target(v_user, p_request_id, 'fee_rule_create');
  v_id uuid;
begin
  if v_target is not null then
    return quad_private.admin_row('fee-rules', v_target);
  end if;
  if not (v_campus = any (v_campuses)) then
    raise exception 'That item could not be found.' using errcode = 'QA450';
  end if;
  begin
    insert into public.fee_rules (campus_id, name, schedule_paise, effective_from)
      values (v_campus, btrim(p_name),
              (select array_agg(e::text::integer order by o) from jsonb_array_elements(p_schedule) with ordinality as x (e, o)),
              p_effective_from)
      returning id into v_id;
  exception
    when check_violation or invalid_text_representation or not_null_violation or numeric_value_out_of_range then
      raise exception 'Fee schedules need four amounts that never increase.' using errcode = 'QA400';
  end;
  perform quad_private.audit(v_user, v_campus, 'fee-rules', v_id::text, 'create', null, quad_private.admin_row('fee-rules', v_id::text));
  perform quad_private.mark_ops_request(v_user, p_request_id, 'fee_rule_create', v_id::text);
  return quad_private.admin_row('fee-rules', v_id::text);
end;
$$;

-- Incidents from admins (source 'admin') and ambassadors (source 'ambassador').
create function quad_private.create_incident(
  p_user uuid, p_source text, p_hub text, p_title text, p_severity text, p_request_id uuid
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_campus text;
  v_target text := quad_private.request_target(p_user, p_request_id, 'incident_create');
  v_id uuid;
begin
  if v_target is not null then
    return quad_private.admin_row('incidents', v_target);
  end if;
  select h.campus_id into v_campus from public.campus_hubs h where h.id = p_hub;
  if v_campus is null or not quad_private.has_role(p_user, p_source, v_campus) then
    raise exception 'That hub could not be found.' using errcode = 'QA404';
  end if;
  if length(btrim(coalesce(p_title, ''))) not between 3 and 160 or p_severity not in ('low', 'medium', 'high') then
    raise exception 'Give a short summary and a severity.' using errcode = 'QA400';
  end if;
  insert into public.incidents (campus_id, hub_id, title, severity, source, created_by)
    values (v_campus, p_hub, btrim(p_title), p_severity, p_source, p_user)
    returning id into v_id;
  perform quad_private.audit(p_user, v_campus, 'incidents', v_id::text, 'create', null, quad_private.admin_row('incidents', v_id::text));
  perform quad_private.mark_ops_request(p_user, p_request_id, 'incident_create', v_id::text);
  return quad_private.admin_row('incidents', v_id::text);
end;
$$;

create function public.admin_create_incident(p_hub_id text, p_title text, p_severity text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform quad_private.admin_campuses(auth.uid());
  return quad_private.create_incident(auth.uid(), 'admin', p_hub_id, p_title, p_severity, p_request_id);
end;
$$;

create function public.admin_audit(p_entity_id text, p_page integer, p_page_size integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.admin_campuses(auth.uid());
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
begin
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id::text, 'actor', a.actor_role, 'action', a.action, 'entity', a.entity, 'entityId', a.entity_id,
        'before', a.before, 'after', a.after, 'at', quad_private.iso(a.at)
      ) order by a.at desc, a.id desc)
      from (
        select * from quad_private.audit_log a
        where a.campus_id = any (v_campuses) and (p_entity_id is null or a.entity_id = p_entity_id)
        order by a.at desc, a.id desc
        offset (v_page - 1) * v_size limit v_size
      ) a
    ), '[]'::jsonb),
    'total', (select count(*) from quad_private.audit_log a
              where a.campus_id = any (v_campuses) and (p_entity_id is null or a.entity_id = p_entity_id)),
    'page', v_page,
    'pageSize', v_size
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Ambassadors
-- ---------------------------------------------------------------------------

create function quad_private.ambassador_campus(p_user uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_campuses text[] := quad_private.role_campuses(p_user, array['ambassador']);
begin
  if p_user is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if cardinality(v_campuses) = 0 then
    raise exception 'Campus ambassadors only.' using errcode = 'QA403';
  end if;
  return v_campuses[1];
end;
$$;

create function quad_private.task_json(p_task public.onboarding_tasks)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('id', p_task.id, 'label', p_task.label, 'detail', p_task.detail,
                            'done', p_task.done, 'version', p_task.version)
$$;

create function public.ambassador_onboarding()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campus text := quad_private.ambassador_campus(auth.uid());
begin
  return jsonb_build_object(
    'campus', (select jsonb_build_object('id', c.id, 'name', c.name) from public.campuses c where c.id = v_campus),
    'hubs', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name) order by h.sort_order, h.id)
                      from public.campus_hubs h where h.campus_id = v_campus), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(quad_private.task_json(t) order by t.sort_order, t.id)
                       from public.onboarding_tasks t where t.campus_id = v_campus), '[]'::jsonb)
  );
end;
$$;

create function public.ambassador_set_task(p_task_id text, p_done boolean, p_version integer, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campus text := quad_private.ambassador_campus(v_user);
  v_task public.onboarding_tasks%rowtype;
begin
  select * into v_task from public.onboarding_tasks t where t.id = p_task_id and t.campus_id = v_campus for update;
  if not found then
    raise exception 'That task could not be found.' using errcode = 'QA450';
  end if;
  if not quad_private.seen_ops_request(v_user, p_request_id, 'onboarding_task', p_task_id) then
    if v_task.version <> p_version then
      raise exception 'This task changed. Refresh to see the latest.' using errcode = 'QA409';
    end if;
    if p_done is null then
      raise exception 'That change is not valid.' using errcode = 'QA400';
    end if;
    update public.onboarding_tasks t set done = p_done, version = t.version + 1, updated_at = now()
      where t.id = p_task_id returning * into v_task;
    perform quad_private.audit(v_user, v_campus, 'onboarding', p_task_id, 'update', null, jsonb_build_object('done', p_done));
    perform quad_private.mark_ops_request(v_user, p_request_id, 'onboarding_task', p_task_id);
  end if;
  select * into v_task from public.onboarding_tasks t where t.id = p_task_id;
  return quad_private.task_json(v_task);
end;
$$;

create function public.ambassador_feedback(
  p_hub_id text, p_category text, p_rating integer, p_note text, p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_campus text := quad_private.ambassador_campus(v_user);
  v_target text := quad_private.request_target(v_user, p_request_id, 'hub_feedback');
  v_id uuid;
begin
  if v_target is not null then
    return jsonb_build_object('id', v_target);
  end if;
  if not exists (select 1 from public.campus_hubs h where h.id = p_hub_id and h.campus_id = v_campus) then
    raise exception 'That hub could not be found.' using errcode = 'QA404';
  end if;
  if p_category not in ('signage', 'wait', 'accessibility', 'cleanliness', 'other')
     or p_rating not between 1 and 5 or length(coalesce(p_note, '')) > 1000 then
    raise exception 'That feedback is not valid.' using errcode = 'QA400';
  end if;
  insert into public.hub_feedback (campus_id, hub_id, category, rating, note, created_by)
    values (v_campus, p_hub_id, p_category, p_rating, btrim(coalesce(p_note, '')), v_user)
    returning id into v_id;
  perform quad_private.mark_ops_request(v_user, p_request_id, 'hub_feedback', v_id::text);
  return jsonb_build_object('id', v_id);
end;
$$;

create function public.ambassador_escalate(p_hub_id text, p_severity text, p_summary text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform quad_private.ambassador_campus(auth.uid());
  return quad_private.create_incident(auth.uid(), 'ambassador', p_hub_id, p_summary, p_severity, p_request_id);
end;
$$;

create function quad_private.suppress(p_value numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_value is null or p_value < 3 then null else p_value end
$$;

create function public.ambassador_metrics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campus text := quad_private.ambassador_campus(auth.uid());
  v_feedback integer;
begin
  select count(*) into v_feedback from public.hub_feedback f
    where f.campus_id = v_campus and f.created_at > now() - interval '7 days';
  return jsonb_build_object(
    'campusName', (select c.name from public.campuses c where c.id = v_campus),
    'generatedAt', quad_private.iso(now()),
    'suppressedBelow', 3,
    'metrics', jsonb_build_array(
      jsonb_build_object('key', 'completedPooledOrders7d', 'label', 'Pooled orders completed (7 days)',
        'value', quad_private.suppress((
          select count(*) from public.orders o join public.checkouts c on c.pool_id = o.pool_id
          join public.campus_hubs h on h.id = c.hub_id
          where h.campus_id = v_campus and o.completed_at > now() - interval '7 days'))),
      jsonb_build_object('key', 'reservations7d', 'label', 'Scheduled pickups reserved (7 days)',
        'value', quad_private.suppress((
          select count(*) from public.scheduled_reservations r
          where r.campus_id = v_campus and r.created_at > now() - interval '7 days'))),
      jsonb_build_object('key', 'feedback7d', 'label', 'Hub feedback received (7 days)',
        'value', quad_private.suppress(v_feedback)),
      jsonb_build_object('key', 'averageFeedbackRating', 'label', 'Average hub rating (7 days)',
        'value', case when v_feedback >= 3 then (
          select round(avg(f.rating), 1) from public.hub_feedback f
          where f.campus_id = v_campus and f.created_at > now() - interval '7 days') end),
      jsonb_build_object('key', 'openEscalations', 'label', 'Open escalations',
        'value', (select count(*) from public.incidents i where i.campus_id = v_campus and i.status <> 'resolved'))
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Operations analytics (issue #18). Same admin check and suppression rules as
-- campus_analytics. Every value is a count or rate over the range with a
-- documented definition in src/lib/analytics/definitions.ts.
-- ---------------------------------------------------------------------------

create function public.operations_analytics(p_range text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz;
  v_windows integer;
  v_on_time integer;
  v_reserved integer;
  v_cancelled integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  -- Platform-wide figures, so only platform administrators (as for campus_analytics).
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Administrators only.' using errcode = 'QA403';
  end if;
  v_from := case p_range
    when '7d' then now() - interval '7 days'
    when '30d' then now() - interval '30 days'
    when 'all' then '-infinity'::timestamptz
  end;
  if v_from is null then
    raise exception 'Unknown range.' using errcode = 'QA400';
  end if;

  -- Windows that ended in range with at least one non-cancelled reservation.
  select count(*), count(*) filter (where w.delay_minutes = 0)
    into v_windows, v_on_time
    from public.service_windows w
    where w.ends_at >= v_from and w.ends_at <= now()
      and exists (select 1 from public.scheduled_reservations r where r.window_id = w.id and r.cancelled_at is null);
  select count(*), count(*) filter (where r.cancelled_at is not null)
    into v_reserved, v_cancelled
    from public.scheduled_reservations r where r.created_at >= v_from;

  return jsonb_build_object(
    'scheduledWindows', v_windows,
    'scheduledPunctualityRate', case when v_windows > 0 then round(100.0 * v_on_time / v_windows, 1) end,
    'reservationsCreated', v_reserved,
    'reservationCancellationRate', case when v_reserved > 0 then round(100.0 * v_cancelled / v_reserved, 1) end,
    'routineParticipants', quad_private.suppress((
      select count(distinct r.user_id) from public.routines r
      where r.status = 'active' and r.created_at <= now())),
    'socialEventJoins', (
      select count(*) from public.dining_participants dp join public.dining_events e on e.id = dp.event_id
      where e.starts_at >= v_from and e.starts_at <= now() and dp.joined_at <= e.starts_at),
    'operationalIssues', (select count(*) from public.incidents i where i.created_at >= v_from),
    'safetyReports', (select count(*) from public.social_reports r where r.created_at >= v_from),
    'vendorDelayedWindows', (
      select count(*) from public.service_windows w
      where w.starts_at >= v_from and w.starts_at <= now() and w.delay_minutes > 0),
    'checkoutFailures', (
      select count(*) from public.checkouts c
      where c.created_at >= v_from and c.status = 'CANCELLED')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema quad_private from public, anon, authenticated;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'admin_list(text, text, text, text, text, integer, integer)',
    'admin_update(text, text, jsonb, integer, uuid)',
    'admin_create_fee_rule(text, text, jsonb, timestamptz, uuid)',
    'admin_create_incident(text, text, text, uuid)',
    'admin_audit(text, integer, integer)',
    'ambassador_onboarding()',
    'ambassador_set_task(text, boolean, integer, uuid)',
    'ambassador_feedback(text, text, integer, text, uuid)',
    'ambassador_escalate(text, text, text, uuid)',
    'ambassador_metrics()',
    'operations_analytics(text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', v_fn);
    execute format('grant execute on function public.%s to authenticated', v_fn);
  end loop;
end;
$$;
