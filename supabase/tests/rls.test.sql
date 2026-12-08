-- Database tests for invite-only sign-up, RLS, lead guard rails and the activity log.
-- Run with:  npm run test:db   (spins up a throwaway local Postgres; never touches Supabase)
\set ON_ERROR_STOP 1

-- ---------------------------------------------------------------------
-- Fixtures (as the superuser = trusted, like the service role)
-- ---------------------------------------------------------------------
insert into public.team_invites (email, role) values
  ('admin@madvert.test', 'admin'),
  ('manager@madvert.test', 'manager'),
  ('sdr1@madvert.test', 'sdr'),
  ('sdr2@madvert.test', 'sdr');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'Admin@Madvert.test'),
  ('00000000-0000-0000-0000-00000000000b', 'manager@madvert.test'),
  ('00000000-0000-0000-0000-000000000001', 'sdr1@madvert.test'),
  ('00000000-0000-0000-0000-000000000002', 'sdr2@madvert.test');

do $$
begin
  assert (select count(*) from public.team_members) = 4, 'invited users become team members';
  assert (select role from public.team_members where email = 'admin@madvert.test') = 'admin', 'admin role from invite';
  assert (select role from public.team_members where email = 'sdr1@madvert.test') = 'sdr', 'sdr role from invite';
  assert (select count(*) from public.team_invites where accepted_at is not null) = 4, 'invites marked accepted';
  assert (select count(*) from public.icps) = 3, 'three seeded ICPs';
  assert (select count(*) from public.sources) = 8, 'eight seeded sources';
  assert (select count(*) from public.settings) = 6, 'six seeded settings';
  assert exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'leads'),
    'leads are published to Realtime';
end $$;

-- Uninvited emails cannot create an auth user (so they never get a session)
do $$
begin
  begin
    insert into auth.users (email) values ('stranger@example.com');
    raise exception 'uninvited sign-up should fail';
  exception when others then
    assert sqlerrm like 'MADVERT_NOT_INVITED%', 'unexpected error: ' || sqlerrm;
  end;
end $$;

insert into public.leads (id, source_kind, company_name, lead_score, score_tier, icp_id)
select '10000000-0000-0000-0000-000000000001', 'reddit', 'Unowned Solar', 80, 'hot', id from public.icps where slug = 'solar-usa';
insert into public.leads (id, source_kind, company_name, owner_id)
values ('10000000-0000-0000-0000-000000000002', 'rss', 'Owned By SDR2', '00000000-0000-0000-0000-000000000002');
insert into public.leads (id, source_kind, company_name, is_dnc)
values ('10000000-0000-0000-0000-000000000003', 'manual', 'Do Not Contact Co', true);
insert into public.leads (id, source_kind, company_name, locked_by, locked_until)
values ('10000000-0000-0000-0000-000000000004', 'manual', 'Locked By SDR2',
        '00000000-0000-0000-0000-000000000002', now() + interval '1 hour');

do $$
begin
  assert (select count(*) from public.lead_events where type = 'created') = 4, 'insert logs a created event';
end $$;

-- ---------------------------------------------------------------------
-- Anonymous visitors see nothing
-- ---------------------------------------------------------------------
set role anon;
do $$
begin
  begin
    perform 1 from public.leads;
    raise exception 'anon should not read leads';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- SDR 1
-- ---------------------------------------------------------------------
set request.jwt.claim.sub to '00000000-0000-0000-0000-000000000001';
set role authenticated;

do $$
declare
  n integer;
  lead_row public.leads%rowtype;
begin
  assert public.my_role() = 'sdr', 'my_role() resolves the SDR';
  assert (select count(*) from public.leads) = 3, 'SDR sees every lead except DNC ones';
  assert (select count(*) from public.icps) = 3, 'SDR can read ICPs';

  -- Working an unowned lead claims it automatically and stamps first touch
  update public.leads set status = 'contacted' where id = '10000000-0000-0000-0000-000000000001';
  select * into lead_row from public.leads where id = '10000000-0000-0000-0000-000000000001';
  assert lead_row.owner_id = '00000000-0000-0000-0000-000000000001', 'first rep to work a lead owns it';
  assert lead_row.first_touch_at is not null, 'first_touch_at is stamped';
  assert (select count(*) from public.lead_events
          where lead_id = lead_row.id and type in ('status_changed', 'assigned')) = 2,
    'stage move and assignment are logged';
  assert (select actor_id from public.lead_events
          where lead_id = lead_row.id and type = 'status_changed') = '00000000-0000-0000-0000-000000000001',
    'event actor is the signed-in rep';

  -- Another rep's lead is invisible to UPDATE
  update public.leads set status = 'contacted' where id = '10000000-0000-0000-0000-000000000002';
  get diagnostics n = row_count;
  assert n = 0, 'SDR cannot move a lead owned by someone else';

  -- Cannot hand a lead to somebody else
  begin
    update public.leads set owner_id = '00000000-0000-0000-0000-000000000002'
      where id = '10000000-0000-0000-0000-000000000001';
    raise exception 'SDR reassigned a lead';
  exception when insufficient_privilege then null;
  end;

  -- Locked by another rep
  begin
    update public.leads set status = 'researching' where id = '10000000-0000-0000-0000-000000000004';
    raise exception 'SDR changed a lead locked by someone else';
  exception when insufficient_privilege then null;
  end;

  -- Settings are admin-only
  update public.settings set value = '{}'::jsonb where key = 'ai';
  get diagnostics n = row_count;
  assert n = 0, 'SDR cannot change settings';

  -- No self-promotion
  begin
    update public.team_members set role = 'admin' where id = '00000000-0000-0000-0000-000000000001';
    raise exception 'SDR promoted themselves';
  exception when insufficient_privilege then null;
  end;
  update public.team_members set full_name = 'Sara SDR' where id = '00000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 1, 'SDR can edit their own name';

  -- Invites are admin-only
  assert (select count(*) from public.team_invites) = 0, 'SDR cannot see invites';
  begin
    insert into public.team_invites (email, role) values ('friend@madvert.test', 'admin');
    raise exception 'SDR created an invite';
  exception when insufficient_privilege then null;
  end;

  -- Manual signal capture must be attributed to yourself
  insert into public.raw_signals (source_kind, url, url_hash, body, captured_by)
  values ('manual', 'https://example.com/p/1', 'hash-1', 'Need more solar leads',
          '00000000-0000-0000-0000-000000000001');
  begin
    insert into public.raw_signals (source_kind, url, url_hash, captured_by)
    values ('manual', 'https://example.com/p/2', 'hash-2', '00000000-0000-0000-0000-000000000002');
    raise exception 'SDR captured a signal as someone else';
  exception when insufficient_privilege then null;
  end;

  -- Audit trail is append-only and attributed
  insert into public.lead_events (lead_id, actor_id, type, payload)
  values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'note',
          '{"body": "Left a voicemail"}');
  begin
    insert into public.lead_events (lead_id, actor_id, type)
    values ('10000000-0000-0000-0000-000000000001', null, 'note');
    raise exception 'SDR wrote an unattributed event';
  exception when insufficient_privilege then null;
  end;
  delete from public.lead_events where lead_id = '10000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'events cannot be deleted';

  -- AI cost data is for managers only
  assert (select count(*) from public.ai_usage) = 0;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- Manager
-- ---------------------------------------------------------------------
set request.jwt.claim.sub to '00000000-0000-0000-0000-00000000000b';
set role authenticated;
do $$
declare
  n integer;
begin
  assert (select count(*) from public.leads) = 4, 'managers also see DNC leads';
  update public.leads set owner_id = '00000000-0000-0000-0000-000000000001'
    where id = '10000000-0000-0000-0000-000000000002';
  get diagnostics n = row_count;
  assert n = 1, 'manager can reassign';
  update public.leads set status = 'researching' where id = '10000000-0000-0000-0000-000000000004';
  get diagnostics n = row_count;
  assert n = 1, 'manager can override a lock';
  update public.settings set value = '{}'::jsonb where key = 'ai';
  get diagnostics n = row_count;
  assert n = 0, 'managers cannot change settings';
  update public.icps set is_active = false where slug = 'solar-usa';
  get diagnostics n = row_count;
  assert n = 1, 'managers can edit ICPs';
end $$;
reset role;

-- ---------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------
set request.jwt.claim.sub to '00000000-0000-0000-0000-00000000000a';
set role authenticated;
do $$
declare
  n integer;
begin
  update public.settings set value = value || '{"monthly_budget_usd": 30}'::jsonb where key = 'ai';
  get diagnostics n = row_count;
  assert n = 1, 'admin can change settings';
  insert into public.team_invites (email, role, full_name, invited_by)
    values ('newrep@madvert.test', 'sdr', 'Priya Nair', '00000000-0000-0000-0000-00000000000a');
  assert (select count(*) from public.team_invites) = 5, 'admin sees every invite';
  insert into public.team_invites (email, role) values ('typo@madvert.test', 'sdr');
  delete from public.team_invites where email = 'typo@madvert.test' and accepted_at is null;
  get diagnostics n = row_count;
  assert n = 1, 'admin can revoke an invite';
  update public.team_members set role = 'manager' where id = '00000000-0000-0000-0000-000000000002';
  get diagnostics n = row_count;
  assert n = 1, 'admin can change roles';
  update public.team_members set is_active = false where id = '00000000-0000-0000-0000-000000000002';
  get diagnostics n = row_count;
  assert n = 1, 'admin can deactivate a member';
end $$;
reset role;

-- An admin-created account (service role) picks up the name and role from the invite.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000003', 'newrep@madvert.test');
do $$
begin
  assert (select full_name from public.team_members where email = 'newrep@madvert.test') = 'Priya Nair',
    'name comes from the invite';
  assert (select role from public.team_members where email = 'newrep@madvert.test') = 'sdr', 'role comes from the invite';
end $$;

-- A deactivated member loses all access immediately.
set request.jwt.claim.sub to '00000000-0000-0000-0000-000000000002';
set role authenticated;
do $$
begin
  assert not public.is_team_member(), 'deactivated member is not a team member';
  assert (select count(*) from public.leads) = 0, 'deactivated member sees no leads';
  assert (select count(*) from public.team_members) = 0, 'deactivated member sees no team';
end $$;
reset role;

\echo 'All database tests passed ✔'
