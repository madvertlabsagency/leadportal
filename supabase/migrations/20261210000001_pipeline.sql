-- =====================================================================
-- Phase 2: the collection + processing pipeline.
--
--  * claim_due_sources()   – atomically picks the connectors that are due,
--                            so two overlapping runs never fetch the same source.
--  * claim_raw_signals()   – a small work queue on raw_signals
--                            (FOR UPDATE SKIP LOCKED + a lease + retry budget).
--  * find_similar_signal() – fuzzy dedupe (exact text hash or SimHash within
--                            a few bits) against earlier signals.
--  * verify_cron_token()   – lets /api/cron/tick check the bearer token that
--                            pg_cron sends, against a secret kept in Supabase Vault.
--  * schedule_collectors() – one click (or one SQL line) to make pg_cron call
--                            the portal every N minutes. Free on every Supabase plan.
--  * ai_spend_summary(), signal_stats(), purge_stale_signals() – housekeeping.
-- Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Scheduler extensions. Both ship with Supabase; we only switch them on.
-- Wrapped so a database without them (local tests) still migrates.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
    exception when others then
      raise notice 'pg_cron not enabled (%). Enable it in Database → Extensions.', sqlerrm;
    end;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    begin
      create extension if not exists pg_net with schema extensions;
    exception when others then
      begin
        create extension if not exists pg_net;
      exception when others then
        raise notice 'pg_net not enabled (%). Enable it in Database → Extensions.', sqlerrm;
      end;
    end;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Indexes for the queue and the dedupe window.
-- ---------------------------------------------------------------------
drop index if exists public.raw_signals_queue_idx;
create index if not exists raw_signals_claim_idx on public.raw_signals (fetched_at)
  where status in ('pending', 'processing', 'error');
create index if not exists raw_signals_recent_simhash_idx on public.raw_signals (created_at desc)
  where simhash is not null;

-- ---------------------------------------------------------------------
-- Connectors that are due (or one specific connector for "Run now").
-- A source stuck in 'running' for 10 minutes (crashed run) is claimable again.
-- ---------------------------------------------------------------------
create or replace function public.claim_due_sources(p_source_id uuid default null, p_limit integer default 10)
returns setof public.sources
language sql
security definer
set search_path = ''
as $$
  with due as (
    select s.id
    from public.sources s
    where s.kind <> 'manual'
      and (
        (p_source_id is not null and s.id = p_source_id)
        or (
          p_source_id is null
          and s.is_enabled
          and (
            s.last_run_at is null
            -- one minute of slack so a 15-minute source is not skipped by a tick that lands a few seconds early
            or s.last_run_at <= now() - make_interval(mins => s.run_every_minutes) + interval '1 minute'
          )
        )
      )
      and (s.last_status <> 'running' or s.last_run_at is null or s.last_run_at < now() - interval '10 minutes')
    order by s.last_run_at nulls first
    limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update skip locked
  )
  update public.sources s
     set last_status = 'running',
         last_run_at = now()
    from due
   where s.id = due.id
  returning s.*;
$$;

-- ---------------------------------------------------------------------
-- Work queue. Picks pending signals (or failed/expired ones whose back-off
-- has passed), marks them 'processing' with a lease, and counts the attempt.
-- After 5 attempts a signal stays in 'error' for a human to look at.
-- ---------------------------------------------------------------------
create or replace function public.claim_raw_signals(
  p_limit integer default 10,
  p_lease_seconds integer default 300,
  p_ids uuid[] default null
)
returns setof public.raw_signals
language sql
security definer
set search_path = ''
as $$
  with picked as (
    select r.id
    from public.raw_signals r
    where (p_ids is null or r.id = any (p_ids))
      and r.attempts < 5
      and (
        r.status = 'pending'
        or (r.status in ('processing', 'error') and coalesce(r.locked_until, '-infinity'::timestamptz) < now())
      )
    order by r.fetched_at
    limit greatest(1, least(coalesce(p_limit, 10), 100))
    for update skip locked
  )
  update public.raw_signals r
     set status = 'processing',
         attempts = r.attempts + 1,
         locked_until = now() + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 300), 900)))
    from picked
   where r.id = picked.id
  returning r.*;
$$;

-- ---------------------------------------------------------------------
-- Dedupe: the earliest earlier signal with the same normalised text, or a
-- SimHash within p_max_distance bits (reposts, cross-posts, small edits land
-- within ~6 bits; different posts on the same topic are 15+ bits apart).
-- ---------------------------------------------------------------------
create or replace function public.find_similar_signal(
  p_signal_id uuid,
  p_days integer default 21,
  p_max_distance integer default 6
)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select o.id
  from public.raw_signals s
  join public.raw_signals o
    on o.id <> s.id
   and o.status <> 'duplicate'
   and o.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 21), 90)))
   and (o.created_at, o.id) < (s.created_at, s.id)
   and (
     (s.content_hash is not null and o.content_hash = s.content_hash)
     or (
       s.simhash is not null and o.simhash is not null
       and bit_count((o.simhash # s.simhash)::bit(64)) <= greatest(0, least(coalesce(p_max_distance, 6), 16))
     )
   )
  where s.id = p_signal_id
  order by o.created_at, o.id
  limit 1;
$$;

-- ---------------------------------------------------------------------
-- Cron bearer token. The token lives only in Supabase Vault; the portal asks
-- the database whether a presented token matches (service role only).
-- ---------------------------------------------------------------------
create or replace function public.verify_cron_token(p_token text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if p_token is null or length(p_token) < 32 then
    return false;
  end if;
  select ds.decrypted_secret into v_secret
  from vault.decrypted_secrets ds
  where ds.name = 'leadportal_cron_token'
  order by ds.created_at desc
  limit 1;
  return v_secret is not null and v_secret = p_token;
end;
$$;

-- ---------------------------------------------------------------------
-- Automatic collection via pg_cron + pg_net.
-- Admins call it from Source health ("Turn on automatic collection"), or run:
--   select public.schedule_collectors('https://your-portal.example.com', 10);
-- ---------------------------------------------------------------------
create or replace function public.schedule_collectors(p_app_url text, p_every_minutes integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := lower(rtrim(trim(coalesce(p_app_url, '')), '/'));
  v_job_id bigint;
  v_command text;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only an admin can change the collection schedule' using errcode = '42501';
  end if;
  if v_url !~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{2,5})?$' then
    raise exception 'The portal address must look like https://leads.example.com' using errcode = '22023';
  end if;
  if p_every_minutes is null or p_every_minutes not between 5 and 60 then
    raise exception 'Run every 5 to 60 minutes' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise exception 'MADVERT_SCHEDULER_UNAVAILABLE: enable the pg_cron and pg_net extensions (Database → Extensions) first'
      using errcode = '55000';
  end if;

  -- One random 64-character token, created once and kept in Vault.
  if not exists (select 1 from vault.secrets where name = 'leadportal_cron_token') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'leadportal_cron_token',
      'Bearer token pg_cron sends to the portal''s /api/cron/tick'
    );
  end if;

  v_command := format(
    $cmd$select net.http_post(
      url := %L,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'leadportal_cron_token' limit 1)
      ),
      body := jsonb_build_object('trigger', 'pg_cron'),
      timeout_milliseconds := 60000
    )$cmd$,
    v_url || '/api/cron/tick'
  );

  -- cron.schedule updates the job in place when the name already exists.
  v_job_id := cron.schedule('leadportal-collect', format('*/%s * * * *', p_every_minutes), v_command);

  insert into public.settings (key, value, description)
  values (
    'scheduler',
    jsonb_build_object('enabled', true, 'app_url', v_url, 'every_minutes', p_every_minutes, 'scheduled_at', now()),
    'Automatic collection: pg_cron calls the portal on this schedule.'
  )
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return jsonb_build_object('job_id', v_job_id, 'app_url', v_url, 'every_minutes', p_every_minutes);
end;
$$;

create or replace function public.unschedule_collectors()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only an admin can change the collection schedule' using errcode = '42501';
  end if;
  -- Nested so cron.job is only referenced when pg_cron is installed.
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'leadportal-collect') then
      perform cron.unschedule('leadportal-collect');
    end if;
  end if;
  update public.settings
     set value = value || jsonb_build_object('enabled', false, 'unscheduled_at', now()), updated_at = now()
   where key = 'scheduler';
  return jsonb_build_object('enabled', false);
end;
$$;

-- What Source health shows about the scheduler (managers and admins).
create or replace function public.collector_schedule_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_has_cron boolean := exists (select 1 from pg_extension where extname = 'pg_cron');
  v_has_net boolean := exists (select 1 from pg_extension where extname = 'pg_net');
  v_job jsonb;
begin
  if auth.uid() is not null and not public.is_manager() then
    raise exception 'Only managers can see the scheduler' using errcode = '42501';
  end if;
  if v_has_cron then
    select jsonb_build_object('schedule', j.schedule, 'active', j.active) into v_job
    from cron.job j where j.jobname = 'leadportal-collect';
  end if;
  return jsonb_build_object(
    'pg_cron', v_has_cron,
    'pg_net', v_has_net,
    'job', v_job,
    'config', (select value from public.settings where key = 'scheduler'),
    'heartbeat', (select value from public.settings where key = 'scheduler_heartbeat')
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Read-only summaries (RLS applies: SECURITY INVOKER).
-- ---------------------------------------------------------------------
create or replace function public.ai_spend_summary(p_since timestamptz default null)
returns table (cost_usd numeric, calls bigint, input_tokens bigint, output_tokens bigint)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(u.cost_usd), 0)::numeric,
         count(*),
         coalesce(sum(u.input_tokens), 0)::bigint,
         coalesce(sum(u.output_tokens), 0)::bigint
  from public.ai_usage u
  where u.created_at >= coalesce(p_since, date_trunc('month', now()));
$$;

create or replace function public.signal_stats(p_since timestamptz default null)
returns table (status public.signal_status, total bigint, recent bigint)
language sql
stable
set search_path = ''
as $$
  select r.status,
         count(*),
         count(*) filter (where r.created_at >= coalesce(p_since, now() - interval '24 hours'))
  from public.raw_signals r
  group by r.status;
$$;

-- ---------------------------------------------------------------------
-- Retention: rejected/duplicate signals (which never became leads) and old
-- run logs are deleted after p_days, so we keep as little third-party text as possible.
-- ---------------------------------------------------------------------
create or replace function public.purge_stale_signals(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(7, least(coalesce(p_days, 30), 365));
  v_signals integer;
  v_runs integer;
begin
  delete from public.raw_signals r
  where r.status in ('rejected', 'duplicate')
    and r.created_at < now() - make_interval(days => v_days)
    and not exists (select 1 from public.leads l where l.raw_signal_id = r.id);
  get diagnostics v_signals = row_count;

  delete from public.source_runs sr where sr.started_at < now() - make_interval(days => v_days * 2);
  get diagnostics v_runs = row_count;

  return jsonb_build_object('signals', v_signals, 'runs', v_runs);
end;
$$;

-- ---------------------------------------------------------------------
-- Who may call what. Worker functions: service role only.
-- ---------------------------------------------------------------------
revoke execute on function public.claim_due_sources(uuid, integer) from public, anon, authenticated;
revoke execute on function public.claim_raw_signals(integer, integer, uuid[]) from public, anon, authenticated;
revoke execute on function public.find_similar_signal(uuid, integer, integer) from public, anon, authenticated;
revoke execute on function public.verify_cron_token(text) from public, anon, authenticated;
revoke execute on function public.purge_stale_signals(integer) from public, anon, authenticated;
grant execute on function public.claim_due_sources(uuid, integer) to service_role;
grant execute on function public.claim_raw_signals(integer, integer, uuid[]) to service_role;
grant execute on function public.find_similar_signal(uuid, integer, integer) to service_role;
grant execute on function public.verify_cron_token(text) to service_role;
grant execute on function public.purge_stale_signals(integer) to service_role;

-- Admin/manager functions check the caller's role themselves.
revoke execute on function public.schedule_collectors(text, integer) from public, anon;
revoke execute on function public.unschedule_collectors() from public, anon;
revoke execute on function public.collector_schedule_status() from public, anon;
grant execute on function public.schedule_collectors(text, integer) to authenticated, service_role;
grant execute on function public.unschedule_collectors() to authenticated, service_role;
grant execute on function public.collector_schedule_status() to authenticated, service_role;

revoke execute on function public.ai_spend_summary(timestamptz) from public, anon;
revoke execute on function public.signal_stats(timestamptz) from public, anon;
grant execute on function public.ai_spend_summary(timestamptz) to authenticated, service_role;
grant execute on function public.signal_stats(timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Sources: the Reddit connector is off until Reddit approves API access
-- (commercial use needs their written agreement). Record that in its config.
-- ---------------------------------------------------------------------
update public.sources
   set config = config || jsonb_build_object('requires_approval', true)
 where kind = 'reddit' and not (config ? 'requires_approval');
