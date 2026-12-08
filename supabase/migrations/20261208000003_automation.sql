-- =====================================================================
-- Automation: invite-only sign-up, lead activity log, lead guard rails,
-- team-member guard rails, Realtime publication.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Invite-only sign-up. Supabase creates the auth user when a magic link
-- is requested; if the email was not invited we abort that insert, so
-- strangers can never get a session.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  invite public.team_invites%rowtype;
begin
  select * into invite from public.team_invites where email = lower(new.email);
  if not found then
    raise exception 'MADVERT_NOT_INVITED: % is not on the team invite list', new.email
      using errcode = 'P0001';
  end if;

  insert into public.team_members (id, email, full_name, role)
  values (
    new.id,
    lower(new.email),
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), initcap(split_part(new.email, '@', 1))),
    invite.role
  )
  on conflict (id) do nothing;

  update public.team_invites set accepted_at = now() where email = invite.email;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------
-- Team member guard: non-admins may only edit their own name/avatar/last_seen.
-- ---------------------------------------------------------------------
create or replace function public.guard_team_member_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- auth.uid() is null for the service role and SQL editor: trusted.
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
       or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email
       or new.icp_ids is distinct from old.icp_ids
       or new.daily_limits is distinct from old.daily_limits then
      raise exception 'Only an admin can change role, status, email, ICP coverage or limits'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_team_member_update
  before update on public.team_members
  for each row execute function public.guard_team_member_update();

-- ---------------------------------------------------------------------
-- Lead guard: locking + automatic ownership + touch timestamps.
--  * A rep cannot change a lead another rep has locked (managers can).
--  * The first rep to move a lead through the pipeline becomes its owner,
--    so two reps never contact the same company.
--  * first_touch_at / last_activity_at are maintained for analytics.
-- ---------------------------------------------------------------------
create or replace function public.guard_lead_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is not null and not public.is_manager() then
    if old.locked_by is not null and old.locked_by <> uid
       and old.locked_until is not null and old.locked_until > now() then
      raise exception 'Lead is locked by another rep until %', old.locked_until
        using errcode = '42501';
    end if;
    if new.locked_by is distinct from old.locked_by
       and new.locked_by is not null and new.locked_by <> uid then
      raise exception 'You can only lock a lead for yourself' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    new.last_activity_at := now();
    if new.owner_id is null and uid is not null and new.status <> 'new' then
      new.owner_id := uid;
    end if;
    if old.first_touch_at is null
       and new.status in ('contacted', 'connected', 'replied', 'meeting_booked', 'proposal', 'won') then
      new.first_touch_at := now();
    end if;
  end if;

  return new;
end;
$$;

create trigger guard_lead_update
  before update on public.leads
  for each row execute function public.guard_lead_update();

-- ---------------------------------------------------------------------
-- Activity log: every lead creation, stage move and (re)assignment.
-- SECURITY DEFINER so system events (actor = null) can be written.
-- ---------------------------------------------------------------------
create or replace function public.log_lead_changes()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into public.lead_events (lead_id, actor_id, type, to_value, payload)
    values (new.id, uid, 'created', new.status::text,
            jsonb_build_object('source_kind', new.source_kind, 'lead_score', new.lead_score,
                               'score_tier', new.score_tier, 'is_sample', new.is_sample));
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.lead_events (lead_id, actor_id, type, from_value, to_value)
    values (new.id, uid, 'status_changed', old.status::text, new.status::text);
  end if;

  if new.owner_id is distinct from old.owner_id then
    insert into public.lead_events (lead_id, actor_id, type, from_value, to_value)
    values (new.id, uid, case when new.owner_id is null then 'unassigned' else 'assigned' end,
            old.owner_id::text, new.owner_id::text);
  end if;

  if new.locked_by is distinct from old.locked_by then
    insert into public.lead_events (lead_id, actor_id, type, from_value, to_value)
    values (new.id, uid, case when new.locked_by is null then 'unlocked' else 'locked' end,
            old.locked_by::text, new.locked_by::text);
  end if;

  return new;
end;
$$;

create trigger log_lead_insert
  after insert on public.leads
  for each row execute function public.log_lead_changes();

create trigger log_lead_update
  after update on public.leads
  for each row execute function public.log_lead_changes();

-- Trigger functions are not meant to be called directly.
revoke execute on function public.handle_new_auth_user() from public;
revoke execute on function public.log_lead_changes() from public;

-- ---------------------------------------------------------------------
-- Realtime: push lead/task/source changes to open dashboards.
-- Realtime applies the subscriber's RLS policies to every change.
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['leads', 'lead_events', 'tasks', 'sources'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;
