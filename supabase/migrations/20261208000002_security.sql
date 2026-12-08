-- =====================================================================
-- Row Level Security
-- Roles: admin (everything), manager (team + config), sdr (work leads).
-- The browser only ever uses the anon key + the user's JWT; collectors and
-- the AI pipeline use the service-role key on the server (bypasses RLS).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Role helpers. SECURITY DEFINER so policies can read team_members
-- without recursing into team_members' own policies.
-- ---------------------------------------------------------------------
create or replace function public.my_role()
returns public.app_role
language sql stable security definer
set search_path = ''
as $$
  select tm.role from public.team_members tm where tm.id = auth.uid() and tm.is_active
$$;

create or replace function public.is_team_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.team_members tm where tm.id = auth.uid() and tm.is_active)
$$;

create or replace function public.is_manager()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.my_role() in ('admin', 'manager'), false)
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

-- ---------------------------------------------------------------------
-- Enable RLS everywhere. Anonymous visitors get nothing.
-- ---------------------------------------------------------------------
alter table public.team_members    enable row level security;
alter table public.team_invites    enable row level security;
alter table public.icps            enable row level security;
alter table public.sources         enable row level security;
alter table public.source_runs     enable row level security;
alter table public.raw_signals     enable row level security;
alter table public.companies       enable row level security;
alter table public.contacts        enable row level security;
alter table public.leads           enable row level security;
alter table public.lead_events     enable row level security;
alter table public.tasks           enable row level security;
alter table public.outreach_drafts enable row level security;
alter table public.dnc_list        enable row level security;
alter table public.settings        enable row level security;
alter table public.ai_usage        enable row level security;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- team_members ---------------------------------------------------------
create policy "team can read team" on public.team_members
  for select to authenticated using ((select public.is_team_member()));
create policy "self or admin can update member" on public.team_members
  for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));
create policy "admin can remove member" on public.team_members
  for delete to authenticated using ((select public.is_admin()));

-- team_invites ---------------------------------------------------------
create policy "admin manages invites" on public.team_invites
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- icps -----------------------------------------------------------------
create policy "team can read icps" on public.icps
  for select to authenticated using ((select public.is_team_member()));
create policy "managers manage icps" on public.icps
  for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));

-- sources / source_runs -------------------------------------------------
create policy "team can read sources" on public.sources
  for select to authenticated using ((select public.is_team_member()));
create policy "managers manage sources" on public.sources
  for all to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy "team can read source runs" on public.source_runs
  for select to authenticated using ((select public.is_team_member()));

-- raw_signals ------------------------------------------------------------
create policy "team can read signals" on public.raw_signals
  for select to authenticated using ((select public.is_team_member()));
create policy "team can capture manual signals" on public.raw_signals
  for insert to authenticated
  with check (
    (select public.is_team_member())
    and captured_by = (select auth.uid())
    and source_kind = 'manual'
    and status = 'pending'
  );
create policy "managers manage signals" on public.raw_signals
  for update to authenticated
  using ((select public.is_manager())) with check ((select public.is_manager()));
create policy "managers delete signals" on public.raw_signals
  for delete to authenticated using ((select public.is_manager()));

-- companies / contacts ----------------------------------------------------
create policy "team can read companies" on public.companies
  for select to authenticated using ((select public.is_team_member()));
create policy "team can add companies" on public.companies
  for insert to authenticated with check ((select public.is_team_member()));
create policy "team can edit companies" on public.companies
  for update to authenticated
  using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "managers delete companies" on public.companies
  for delete to authenticated using ((select public.is_manager()));

create policy "team can read contacts" on public.contacts
  for select to authenticated using ((select public.is_team_member()));
create policy "team can add contacts" on public.contacts
  for insert to authenticated with check ((select public.is_team_member()));
create policy "team can edit contacts" on public.contacts
  for update to authenticated
  using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "managers delete contacts" on public.contacts
  for delete to authenticated using ((select public.is_manager()));

-- leads -------------------------------------------------------------------
-- Everyone on the team sees every lead except Do-Not-Contact ones (managers still see those).
create policy "team can read leads" on public.leads
  for select to authenticated
  using ((select public.is_team_member()) and (not is_dnc or (select public.is_manager())));
create policy "managers add leads" on public.leads
  for insert to authenticated with check ((select public.is_manager()));
-- SDRs may work unowned leads or their own; they may claim (owner := self) or release (owner := null),
-- but never hand a lead to somebody else. Managers can do anything.
create policy "work own or unowned leads" on public.leads
  for update to authenticated
  using (
    (select public.is_manager())
    or ((select public.is_team_member()) and (owner_id is null or owner_id = (select auth.uid())))
  )
  with check (
    (select public.is_manager())
    or ((select public.is_team_member()) and (owner_id is null or owner_id = (select auth.uid())))
  );
create policy "admin deletes leads" on public.leads
  for delete to authenticated using ((select public.is_admin()));

-- lead_events (append-only audit trail) -----------------------------------
create policy "team can read events" on public.lead_events
  for select to authenticated using ((select public.is_team_member()));
create policy "team logs own events" on public.lead_events
  for insert to authenticated
  with check ((select public.is_team_member()) and actor_id = (select auth.uid()));

-- tasks ---------------------------------------------------------------------
create policy "team can read tasks" on public.tasks
  for select to authenticated using ((select public.is_team_member()));
create policy "team creates tasks" on public.tasks
  for insert to authenticated
  with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "assignee, creator or manager updates task" on public.tasks
  for update to authenticated
  using (
    (select public.is_manager())
    or ((select public.is_team_member()) and (assignee_id = (select auth.uid()) or created_by = (select auth.uid())))
  )
  with check ((select public.is_team_member()));
create policy "creator or manager deletes task" on public.tasks
  for delete to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()));

-- outreach_drafts -------------------------------------------------------------
create policy "team can read drafts" on public.outreach_drafts
  for select to authenticated using ((select public.is_team_member()));
create policy "team creates drafts" on public.outreach_drafts
  for insert to authenticated
  with check ((select public.is_team_member()) and created_by = (select auth.uid()));
create policy "author or manager edits draft" on public.outreach_drafts
  for update to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()))
  with check ((select public.is_team_member()));
create policy "author or manager deletes draft" on public.outreach_drafts
  for delete to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()));

-- dnc_list: anyone on the team can add (compliance first); managers remove -------
create policy "team can read dnc" on public.dnc_list
  for select to authenticated using ((select public.is_team_member()));
create policy "team adds dnc" on public.dnc_list
  for insert to authenticated
  with check ((select public.is_team_member()) and added_by = (select auth.uid()));
create policy "managers remove dnc" on public.dnc_list
  for delete to authenticated using ((select public.is_manager()));

-- settings ------------------------------------------------------------------
create policy "team can read settings" on public.settings
  for select to authenticated using ((select public.is_team_member()));
create policy "admin writes settings" on public.settings
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ai_usage ------------------------------------------------------------------
create policy "managers read ai usage" on public.ai_usage
  for select to authenticated using ((select public.is_manager()));
