-- Realtime invalidation (issue #5) and reliability (issue #16).
--
-- Realtime: row triggers broadcast data-free {kind, id, at} signals on
-- private channels (see src/lib/realtime/types.ts). Clients refetch through
-- the authorized API. Topic access is checked by public.realtime_topic_allowed
-- through an RLS policy on realtime.messages. When Realtime is not running,
-- signals are skipped and clients keep polling. Broadcast failures never
-- block the transaction that caused them.
--
-- Background processing: public.run_maintenance() settles overdue pools and
-- checkout deadlines, sends due reminders and prunes old idempotency and
-- rate-limit rows. Each step is idempotent and safe to repeat or run
-- concurrently with requests (an advisory lock keeps one run at a time).
-- pg_cron runs it every minute when available; otherwise reads still settle
-- lazily as before.
--
-- Shared rate limits: public.take_rate_limit is a fixed-window counter in the
-- database, so every app instance shares it. Signed-in callers are keyed by
-- account; signed-out callers by a server-side HMAC of their address.

-- ---------------------------------------------------------------------------
-- Realtime signals
-- ---------------------------------------------------------------------------

create function quad_private.signal(p_topic text, p_kind text, p_id text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_topic is null or to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  execute 'select realtime.send($1, $2, $3, true)'
    using jsonb_build_object('kind', p_kind, 'id', p_id, 'at', quad_private.iso(now())), 'invalidate', p_topic;
exception
  when others then
    -- Realtime is best effort; polling recovers anything missed.
    null;
end;
$$;

create function quad_private.signal_pools()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pools%rowtype := coalesce(new, old);
begin
  perform quad_private.signal('hub:' || v_row.hub_id, 'pools', v_row.id::text);
  return null;
end;
$$;

create function quad_private.signal_windows()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row public.service_windows%rowtype := coalesce(new, old);
begin
  perform quad_private.signal('hub:' || v_row.hub_id, 'slots', v_row.id::text);
  perform quad_private.signal('vendor:' || v_row.restaurant_id, 'batches', v_row.id::text);
  return null;
end;
$$;

create function quad_private.signal_reservations()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row public.scheduled_reservations%rowtype := coalesce(new, old);
begin
  perform quad_private.signal('user:' || v_row.user_id::text, 'reservation', v_row.id::text);
  perform quad_private.signal('staff:' || v_row.hub_id, 'bags', null);
  perform quad_private.signal('vendor:' || v_row.restaurant_id, 'batches', v_row.window_id::text);
  return null;
end;
$$;

create function quad_private.signal_checkouts()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in select cp.user_id from public.checkout_participants cp where cp.pool_id = new.pool_id loop
    perform quad_private.signal('user:' || v_user::text, 'checkout', new.pool_id::text);
  end loop;
  return null;
end;
$$;

create function quad_private.signal_orders()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_bag record;
begin
  for v_bag in
    select b.user_id, coalesce(b.alternate_hub_id, c.hub_id) as hub_id, c.restaurant_id
    from public.order_bags b join public.checkouts c on c.pool_id = new.pool_id
    where b.order_id = new.id
  loop
    perform quad_private.signal('user:' || v_bag.user_id::text, 'order', new.id::text);
    perform quad_private.signal('staff:' || v_bag.hub_id, 'bags', null);
  end loop;
  perform quad_private.signal('vendor:' || c.restaurant_id, 'batches', new.id::text)
    from public.checkouts c where c.pool_id = new.pool_id;
  return null;
end;
$$;

create function quad_private.signal_bags()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform quad_private.signal('user:' || new.user_id::text, 'order', new.order_id::text);
  perform quad_private.signal('staff:' || coalesce(new.alternate_hub_id, c.hub_id), 'bags', null)
    from public.orders o join public.checkouts c on c.pool_id = o.pool_id where o.id = new.order_id;
  return null;
end;
$$;

create function quad_private.signal_notifications()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform quad_private.signal('user:' || new.user_id::text, 'notification', null);
  return null;
end;
$$;

create function quad_private.signal_events()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform quad_private.signal('hub:' || new.hub_id, 'events', new.id);
  return null;
end;
$$;

create function quad_private.signal_menu()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.available is distinct from old.available then
    perform quad_private.signal('vendor:' || new.restaurant_id, 'menu', new.id);
  end if;
  return null;
end;
$$;

create trigger pools_signal after insert or update or delete on public.pools
  for each row execute function quad_private.signal_pools();
create trigger service_windows_signal after insert or update on public.service_windows
  for each row execute function quad_private.signal_windows();
create trigger scheduled_reservations_signal after insert or update on public.scheduled_reservations
  for each row execute function quad_private.signal_reservations();
create trigger checkouts_signal after update on public.checkouts
  for each row execute function quad_private.signal_checkouts();
create trigger orders_signal after update on public.orders
  for each row execute function quad_private.signal_orders();
create trigger order_bags_signal after insert or update on public.order_bags
  for each row execute function quad_private.signal_bags();
create trigger notifications_signal after insert on public.notifications
  for each row execute function quad_private.signal_notifications();
create trigger dining_events_signal after update on public.dining_events
  for each row execute function quad_private.signal_events();
create trigger menu_items_signal after update on public.menu_items
  for each row execute function quad_private.signal_menu();

-- Which private topics the caller may receive.
create function public.realtime_topic_allowed(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_kind text := split_part(coalesce(p_topic, ''), ':', 1);
  v_id text := substr(coalesce(p_topic, ''), length(split_part(coalesce(p_topic, ''), ':', 1)) + 2);
begin
  if v_user is null or v_id = '' then
    return false;
  end if;
  return case v_kind
    when 'hub' then exists (select 1 from public.campus_hubs h where h.id = v_id)
    when 'user' then v_id = v_user::text
    when 'staff' then quad_private.can_staff_hub(v_user, v_id)
    when 'vendor' then quad_private.can_vend(v_user, v_id)
    else false
  end;
end;
$$;

revoke execute on function public.realtime_topic_allowed(text) from public, anon;
grant execute on function public.realtime_topic_allowed(text) to authenticated;

-- Installs the receive policy once Realtime has created realtime.messages.
-- Safe to run repeatedly; run it again after enabling Realtime on a stack
-- where it was off when this migration ran.
create function quad_private.install_realtime_policy()
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if to_regclass('realtime.messages') is null then
    return false;
  end if;
  execute 'drop policy if exists "Quad invalidation topics" on realtime.messages';
  execute $policy$
    create policy "Quad invalidation topics" on realtime.messages
      for select to authenticated
      using (realtime.messages.extension = 'broadcast' and public.realtime_topic_allowed((select realtime.topic())))
  $policy$;
  return true;
end;
$$;

select quad_private.install_realtime_policy();

-- ---------------------------------------------------------------------------
-- Background maintenance
-- ---------------------------------------------------------------------------

create table quad_private.maintenance_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  settled_pools integer not null default 0,
  settled_checkouts integer not null default 0,
  reminders integer not null default 0,
  pruned integer not null default 0,
  failures integer not null default 0
);

create index maintenance_runs_started_idx on quad_private.maintenance_runs (started_at desc);

create function public.run_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run bigint;
  v_id uuid;
  v_pools integer := 0;
  v_checkouts integer := 0;
  v_failures integer := 0;
  v_reminders integer := 0;
  v_pruned integer := 0;
  v_count integer;
begin
  -- One run at a time; a concurrent call returns immediately.
  if not pg_try_advisory_xact_lock(hashtextextended('quad:maintenance', 0)) then
    return jsonb_build_object('skipped', true);
  end if;
  insert into quad_private.maintenance_runs default values returning id into v_run;

  for v_id in
    select p.id from public.pools p where p.status = 'OPEN' and p.closes_at <= now() order by p.closes_at, p.id limit 500
  loop
    begin
      perform quad_private.settle_pool(v_id);
      v_pools := v_pools + 1;
    exception when others then
      v_failures := v_failures + 1;
    end;
  end loop;

  for v_id in
    select c.pool_id from public.checkouts c
    where c.status in ('AWAITING_CONFIRMATION', 'AWAITING_PAYMENT') and c.confirm_deadline <= now()
    order by c.confirm_deadline, c.pool_id limit 500
  loop
    begin
      perform quad_private.settle_checkout(v_id);
      v_checkouts := v_checkouts + 1;
    exception when others then
      v_failures := v_failures + 1;
    end;
  end loop;

  begin
    v_reminders := quad_private.process_reminders(null);
  exception when others then
    v_failures := v_failures + 1;
  end;

  delete from quad_private.ops_requests r where r.created_at < now() - interval '7 days';
  get diagnostics v_count = row_count;
  v_pruned := v_count;
  delete from quad_private.rate_buckets b where b.window_start < now() - interval '1 hour';
  get diagnostics v_count = row_count;
  v_pruned := v_pruned + v_count;
  delete from quad_private.maintenance_runs m where m.started_at < now() - interval '7 days';

  update quad_private.maintenance_runs m
    set finished_at = clock_timestamp(), settled_pools = v_pools, settled_checkouts = v_checkouts,
        reminders = v_reminders, pruned = v_pruned, failures = v_failures
    where m.id = v_run;
  return jsonb_build_object('settledPools', v_pools, 'settledCheckouts', v_checkouts,
                            'reminders', v_reminders, 'pruned', v_pruned, 'failures', v_failures);
end;
$$;

-- Health of background processing, for administrators. "Stalled" counts
-- transitions overdue by more than two minutes, which a healthy scheduler or
-- lazy settlement would have handled.
create function public.maintenance_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to continue.' using errcode = 'QA401';
  end if;
  if not quad_private.is_admin_anywhere(auth.uid()) and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Administrators only.' using errcode = 'QA403';
  end if;
  return jsonb_build_object(
    'lastRunAt', (select quad_private.iso(max(m.finished_at)) from quad_private.maintenance_runs m),
    'lastFailures', coalesce((select m.failures from quad_private.maintenance_runs m order by m.started_at desc limit 1), 0),
    'scheduler', exists (
      select 1 from pg_catalog.pg_extension e where e.extname = 'pg_cron'
    ),
    'stalledPools', (select count(*) from public.pools p where p.status = 'OPEN' and p.closes_at < now() - interval '2 minutes'),
    'stalledCheckouts', (
      select count(*) from public.checkouts c
      where c.status in ('AWAITING_CONFIRMATION', 'AWAITING_PAYMENT') and c.confirm_deadline < now() - interval '2 minutes'
    ),
    'serverTime', quad_private.iso(now())
  );
end;
$$;

revoke execute on function public.run_maintenance() from public, anon, authenticated;
grant execute on function public.run_maintenance() to service_role;
revoke execute on function public.maintenance_status() from public, anon;
grant execute on function public.maintenance_status() to authenticated;

-- Schedule every minute where pg_cron is available. Failure here never blocks
-- the migration: lazy settlement on reads remains the fallback.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('quad-maintenance', '* * * * *', 'select public.run_maintenance()');
exception
  when others then
    raise notice 'pg_cron unavailable (%); maintenance runs lazily or via the service role.', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shared rate limits
-- ---------------------------------------------------------------------------

create table quad_private.rate_buckets (
  scope text not null,
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (scope, key, window_start)
);

create index rate_buckets_window_idx on quad_private.rate_buckets (window_start);

-- Fixed-window counter shared by every app instance. Signed-in callers are
-- always keyed by their account (p_key is ignored); signed-out callers must
-- pass a 64-hex HMAC computed on the server, so one client cannot spend
-- another's allowance.
create function public.take_rate_limit(p_scope text, p_key text, p_limit integer, p_window_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_key text;
  v_window timestamptz;
  v_hits integer;
begin
  if p_scope !~ '^[a-z_]{1,32}$' or p_limit not between 1 and 10000 or p_window_seconds not between 1 and 3600 then
    raise exception 'That request is not valid.' using errcode = 'QA400';
  end if;
  if v_user is not null then
    v_key := 'u:' || v_user::text;
  elsif p_key ~ '^[0-9a-f]{64}$' then
    v_key := 'a:' || p_key;
  else
    raise exception 'That request is not valid.' using errcode = 'QA400';
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into quad_private.rate_buckets (scope, key, window_start, hits)
    values (p_scope, v_key, v_window, 1)
    on conflict (scope, key, window_start) do update set hits = quad_private.rate_buckets.hits + 1
    returning hits into v_hits;
  return jsonb_build_object(
    'allowed', v_hits <= p_limit,
    'remaining', greatest(p_limit - v_hits, 0),
    'resetAt', quad_private.iso(v_window + make_interval(secs => p_window_seconds))
  );
end;
$$;

revoke execute on function public.take_rate_limit(text, text, integer, integer) from public;
grant execute on function public.take_rate_limit(text, text, integer, integer) to anon, authenticated;

revoke all on all tables in schema quad_private from anon, authenticated;
revoke execute on all functions in schema quad_private from public, anon, authenticated;
