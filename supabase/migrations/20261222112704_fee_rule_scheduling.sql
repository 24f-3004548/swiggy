-- Scheduled fee rules.
--
-- Previously activating a rule retired the campus's current one immediately,
-- so a rule scheduled for later left the campus on the default until it took
-- effect. Now several rules may be active; the applicable rule is the active
-- one with the latest effective time that has already passed. Admins retire
-- old rules explicitly. Confirmed quotes remain snapshots.

drop index public.fee_rules_one_active_idx;
create index fee_rules_campus_active_idx on public.fee_rules (campus_id, effective_from desc) where status = 'active';

-- Two active rules may not share an effective time on one campus (ambiguous).
create unique index fee_rules_active_effective_idx on public.fee_rules (campus_id, effective_from) where status = 'active';

create function quad_private.applicable_fee_rule(p_hub_id text)
returns public.fee_rules
language sql
stable
set search_path = ''
as $$
  select f.*
  from public.fee_rules f
  join public.campus_hubs h on h.campus_id = f.campus_id
  where h.id = p_hub_id and f.status = 'active' and f.effective_from <= now()
  order by f.effective_from desc, f.created_at desc
  limit 1
$$;

create or replace function quad_private.hub_fee_schedule(p_hub_id text)
returns integer[]
language sql
stable
set search_path = ''
as $$
  select coalesce((quad_private.applicable_fee_rule(p_hub_id)).schedule_paise, array[4000, 2000, 1000, 0])
$$;

create or replace function public.fee_schedule(p_hub_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rule public.fee_rules%rowtype;
begin
  if not exists (select 1 from public.campus_hubs h where h.id = p_hub_id) then
    raise exception 'That hub does not exist.' using errcode = 'QA404';
  end if;
  v_rule := quad_private.applicable_fee_rule(p_hub_id);
  return jsonb_build_object(
    'schedulePaise', to_jsonb(quad_private.hub_fee_schedule(p_hub_id)),
    'ruleId', v_rule.id,
    'ruleVersion', v_rule.version,
    'illustrative', true
  );
end;
$$;

select quad_private.patch_function(
  'public.admin_update(text, text, jsonb, integer, uuid)',
  $from$        -- Activating a rule retires the campus's current active rule.
        if p_patch ->> 'status' = 'active' then
          update public.fee_rules f set status = 'retired', version = f.version + 1, updated_at = now()
            where f.campus_id = v_campus and f.status = 'active' and f.id::text <> p_id;
        end if;
$from$,
  $to$        -- Several rules may be active; the latest effective one applies (see applicable_fee_rule).
$to$
);

revoke execute on all functions in schema quad_private from public, anon, authenticated;
