-- =====================================================================
-- Madvert Labs Lead Portal — complete database setup (generated file).
-- Paste into Supabase → SQL Editor → Run, ONCE, on a new project.
-- Do not edit by hand: change supabase/migrations/* then run `npm run db:bundle`.
-- =====================================================================

-- >>> migrations/20261208000001_core_schema.sql
-- =====================================================================
-- Madvert Labs Intent Lead Portal — core schema
-- Tables: team_members, team_invites, icps, sources, source_runs,
--         raw_signals, companies, contacts, leads, lead_events, tasks,
--         outreach_drafts, dnc_list, settings, ai_usage
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- Enums (closed sets that the UI and pipeline rely on)
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'manager', 'sdr');

create type public.lead_status as enum (
  'new', 'researching', 'contacted', 'connected', 'replied',
  'meeting_booked', 'proposal', 'won', 'lost', 'not_a_fit'
);

create type public.intent_type as enum (
  'looking_for_agency', 'hiring_marketer', 'complaining_about_leads',
  'asking_recommendation', 'other'
);

create type public.urgency_level as enum ('high', 'medium', 'low');
create type public.score_tier as enum ('hot', 'warm', 'cold');

create type public.signal_status as enum (
  'pending', 'processing', 'accepted', 'rejected', 'duplicate', 'error'
);

create type public.task_status as enum ('open', 'done', 'skipped');
create type public.dnc_kind as enum ('email', 'domain', 'phone');

-- ---------------------------------------------------------------------
-- Shared helper: keep updated_at fresh
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Team
-- ---------------------------------------------------------------------
create table public.team_members (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null unique check (email = lower(email)),
  full_name     text,
  avatar_url    text,
  role          public.app_role not null default 'sdr',
  icp_ids       uuid[] not null default '{}',      -- ICPs this rep covers (round-robin)
  daily_limits  jsonb not null default '{}'::jsonb, -- per-rep overrides of settings.daily_limits
  is_active     boolean not null default true,
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.team_members is 'One row per portal user. Created automatically on first sign-in if the email was invited.';

-- Only invited emails can sign in. The first admin is invited from the SQL editor (see README).
create table public.team_invites (
  email        text primary key check (email = lower(email) and position('@' in email) > 1),
  role         public.app_role not null default 'sdr',
  invited_by   uuid references public.team_members (id) on delete set null,
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz
);

-- ---------------------------------------------------------------------
-- ICPs (editable from Settings — never hard-coded in the app)
-- ---------------------------------------------------------------------
create table public.icps (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name               text not null check (length(name) between 2 and 80),
  geography          text not null,                     -- label shown in UI, e.g. "Dubai / UAE"
  countries          text[] not null default '{}',      -- ISO-3166 alpha-2, e.g. {US} or {AE}
  cities             text[] not null default '{}',
  industry_keywords  text[] not null default '{}',
  intent_keywords    text[] not null default '{}',      -- positive signals
  negative_keywords  text[] not null default '{}',      -- job seekers, agencies selling, spam…
  description        text,
  color              text not null default '#0f6bff' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_active          boolean not null default true,
  sort_order         integer not null default 0,
  created_by         uuid references public.team_members (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Source connectors + run log (Source Health page)
-- ---------------------------------------------------------------------
create table public.sources (
  id                    uuid primary key default gen_random_uuid(),
  kind                  text not null check (kind ~ '^[a-z0-9_]+$'),  -- reddit, rss, google_alerts, ats, hackernews, x, manual
  name                  text not null,
  config                jsonb not null default '{}'::jsonb,
  is_enabled            boolean not null default false,
  run_every_minutes     integer not null default 15 check (run_every_minutes between 5 and 1440),
  last_run_at           timestamptz,
  last_success_at       timestamptz,
  last_status           text not null default 'never'
                          check (last_status in ('never', 'running', 'ok', 'error')),
  last_items_found      integer not null default 0,
  total_items_found     integer not null default 0,
  last_error            text,
  consecutive_failures  integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (kind, name)
);

create table public.source_runs (
  id              bigint generated always as identity primary key,
  source_id       uuid not null references public.sources (id) on delete cascade,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  status          text not null default 'running' check (status in ('running', 'ok', 'error')),
  items_fetched   integer not null default 0,
  items_new       integer not null default 0,
  error           text,
  log             jsonb not null default '[]'::jsonb
);
create index source_runs_source_started_idx on public.source_runs (source_id, started_at desc);

-- ---------------------------------------------------------------------
-- Raw signals: everything a connector fetched, before AI classification.
-- Doubles as the processing queue (status + locked_until lease).
-- ---------------------------------------------------------------------
create table public.raw_signals (
  id                uuid primary key default gen_random_uuid(),
  source_id         uuid references public.sources (id) on delete set null,
  source_kind       text not null check (source_kind ~ '^[a-z0-9_]+$'),
  external_id       text,
  url               text not null,
  url_hash          text not null unique,   -- sha256 of the normalised URL (exact dedupe)
  content_hash      text,                   -- sha256 of normalised text (exact text dedupe)
  simhash           bigint,                 -- 64-bit simhash (fuzzy dedupe)
  author            text,
  author_url        text,
  title             text,
  body              text,
  posted_at         timestamptz,
  fetched_at        timestamptz not null default now(),
  raw               jsonb not null default '{}'::jsonb,
  status            public.signal_status not null default 'pending',
  attempts          smallint not null default 0,
  locked_until      timestamptz,
  processed_at      timestamptz,
  rejection_reason  text,
  classification    jsonb,
  duplicate_of      uuid references public.raw_signals (id) on delete set null,
  captured_by       uuid references public.team_members (id) on delete set null,
  created_at        timestamptz not null default now()
);
create index raw_signals_queue_idx on public.raw_signals (fetched_at)
  where status in ('pending', 'error');
create index raw_signals_content_hash_idx on public.raw_signals (content_hash) where content_hash is not null;
create index raw_signals_source_external_idx on public.raw_signals (source_kind, external_id);
create index raw_signals_status_created_idx on public.raw_signals (status, created_at desc);

-- ---------------------------------------------------------------------
-- Companies + contacts (business contact data only — never personal/home data)
-- ---------------------------------------------------------------------
create table public.companies (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  normalized_name  text generated always as (lower(regexp_replace(name, '[^[:alnum:]]+', '', 'g'))) stored,
  domain           text unique check (domain is null or domain = lower(domain)),
  website          text,
  description      text,
  industry         text,
  country          text check (country is null or country ~ '^[A-Z]{2}$'),
  city             text,
  address          text,                   -- business address only
  email            text,
  phone            text,
  whatsapp         text,
  linkedin_url     text,
  x_url            text,
  instagram_url    text,
  facebook_url     text,
  logo_url         text,
  employee_range   text,
  enrichment       jsonb not null default '{}'::jsonb,  -- per-field provenance: where each value was found
  enriched_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index companies_normalized_name_trgm_idx on public.companies
  using gin (normalized_name extensions.gin_trgm_ops);

create table public.contacts (
  id                   uuid primary key default gen_random_uuid(),
  company_id           uuid references public.companies (id) on delete cascade,
  full_name            text,
  role                 text,
  is_decision_maker    boolean not null default false,
  email                text,
  email_status         text not null default 'unknown'
                         check (email_status in ('public', 'guessed', 'mx_valid', 'unknown')),
  phone                text,
  whatsapp             text,
  linkedin_url         text,
  linkedin_confidence  text check (linkedin_confidence in ('exact', 'search')),
  x_url                text,
  instagram_url        text,
  data_source          text,               -- human-readable: "company website /team page"
  source_url           text,               -- the page this contact was found on
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index contacts_company_idx on public.contacts (company_id);
create index contacts_email_idx on public.contacts (lower(email)) where email is not null;

-- ---------------------------------------------------------------------
-- Leads: an accepted, scored intent signal tied to a company/contact.
-- A few fields are denormalised so the Live Feed needs one cheap query.
-- ---------------------------------------------------------------------
create table public.leads (
  id                  uuid primary key default gen_random_uuid(),
  raw_signal_id       uuid unique references public.raw_signals (id) on delete set null,
  icp_id              uuid references public.icps (id) on delete set null,
  company_id          uuid references public.companies (id) on delete set null,
  primary_contact_id  uuid references public.contacts (id) on delete set null,

  company_name        text,
  person_name         text,
  person_role         text,
  country             text check (country is null or country ~ '^[A-Z]{2}$'),
  city                text,

  intent_type         public.intent_type not null default 'other',
  intent_score        smallint not null default 0 check (intent_score between 0 and 100),
  urgency             public.urgency_level not null default 'medium',
  lead_score          smallint not null default 0 check (lead_score between 0 and 100),
  score_tier          public.score_tier not null default 'cold',
  score_breakdown     jsonb not null default '{}'::jsonb,
  summary             text,                -- AI one-line summary
  evidence_quote      text,                -- ≤ 25 words quoted from the post
  ai_reasoning        text,

  source_kind         text not null check (source_kind ~ '^[a-z0-9_]+$'),
  source_url          text,
  signal_posted_at    timestamptz,
  channels            text[] not null default '{}',   -- contact channels found: email, phone, linkedin, whatsapp…

  status              public.lead_status not null default 'new',
  owner_id            uuid references public.team_members (id) on delete set null,
  locked_by           uuid references public.team_members (id) on delete set null,
  locked_until        timestamptz,
  tags                text[] not null default '{}',
  is_dnc              boolean not null default false,  -- matched the Do-Not-Contact list → hidden
  is_sample           boolean not null default false,  -- inserted by the fake-lead script

  first_touch_at      timestamptz,
  last_activity_at    timestamptz,
  next_follow_up_at   timestamptz,

  search              tsvector generated always as (
                        to_tsvector('simple',
                          coalesce(company_name, '') || ' ' || coalesce(person_name, '') || ' ' ||
                          coalesce(person_role, '') || ' ' || coalesce(summary, '') || ' ' ||
                          coalesce(evidence_quote, ''))
                      ) stored,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
-- Live Feed: newest first, DNC hidden
create index leads_feed_idx on public.leads (created_at desc) where not is_dnc;
create index leads_icp_feed_idx on public.leads (icp_id, created_at desc) where not is_dnc;
create index leads_tier_feed_idx on public.leads (score_tier, created_at desc) where not is_dnc;
create index leads_score_idx on public.leads (lead_score desc);
create index leads_status_idx on public.leads (status, updated_at desc);
create index leads_owner_idx on public.leads (owner_id, status);
create index leads_company_idx on public.leads (company_id);
create index leads_country_idx on public.leads (country);
create index leads_search_idx on public.leads using gin (search);
create index leads_channels_idx on public.leads using gin (channels);
create index leads_sample_idx on public.leads (is_sample) where is_sample;

-- ---------------------------------------------------------------------
-- Activity log (immutable). Notes are events of type 'note'.
-- ---------------------------------------------------------------------
create table public.lead_events (
  id          bigint generated always as identity primary key,
  lead_id     uuid not null references public.leads (id) on delete cascade,
  actor_id    uuid references public.team_members (id) on delete set null,  -- null = system
  type        text not null check (type ~ '^[a-z_]+$'),
  from_value  text,
  to_value    text,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index lead_events_lead_idx on public.lead_events (lead_id, created_at desc);
create index lead_events_actor_idx on public.lead_events (actor_id, created_at desc);
create index lead_events_type_idx on public.lead_events (type, created_at desc);

-- ---------------------------------------------------------------------
-- Tasks & follow-ups
-- ---------------------------------------------------------------------
create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid references public.leads (id) on delete cascade,
  assignee_id   uuid references public.team_members (id) on delete set null,
  created_by    uuid references public.team_members (id) on delete set null,
  kind          text not null default 'follow_up'
                  check (kind in ('follow_up', 'call', 'email', 'linkedin', 'whatsapp', 'research', 'other')),
  title         text not null check (length(title) between 1 and 200),
  notes         text,
  due_at        timestamptz not null,
  status        public.task_status not null default 'open',
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index tasks_assignee_due_idx on public.tasks (assignee_id, status, due_at);
create index tasks_lead_idx on public.tasks (lead_id);

-- ---------------------------------------------------------------------
-- AI outreach drafts
-- ---------------------------------------------------------------------
create table public.outreach_drafts (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads (id) on delete cascade,
  channel     text not null check (channel in (
                'linkedin_note', 'linkedin_followup_1', 'linkedin_followup_2', 'linkedin_followup_3',
                'email', 'email_followup_1', 'email_followup_2', 'whatsapp', 'call_opener')),
  tone        text not null default 'friendly',
  subject     text,
  body        text not null,
  model       text,
  is_edited   boolean not null default false,
  created_by  uuid references public.team_members (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index outreach_drafts_lead_idx on public.outreach_drafts (lead_id, channel, created_at desc);

-- ---------------------------------------------------------------------
-- Compliance: global Do-Not-Contact list
-- ---------------------------------------------------------------------
create table public.dnc_list (
  id          uuid primary key default gen_random_uuid(),
  kind        public.dnc_kind not null,
  value       text not null,   -- normalised: lowercase email/domain, digits-only phone with country code
  reason      text,
  added_by    uuid references public.team_members (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (kind, value)
);

-- ---------------------------------------------------------------------
-- Settings (key/value JSON; secrets stay in env vars, never here)
-- ---------------------------------------------------------------------
create table public.settings (
  key          text primary key check (key ~ '^[a-z0-9_.]+$'),
  value        jsonb not null,
  description  text,
  updated_by   uuid references public.team_members (id) on delete set null,
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- AI usage + cost tracking (budget cap)
-- ---------------------------------------------------------------------
create table public.ai_usage (
  id                  bigint generated always as identity primary key,
  created_at          timestamptz not null default now(),
  model               text not null,
  purpose             text not null check (purpose in ('classify', 'enrich', 'draft', 'other')),
  input_tokens        integer not null default 0,
  output_tokens       integer not null default 0,
  cache_read_tokens   integer not null default 0,
  cache_write_tokens  integer not null default 0,
  cost_usd            numeric(12, 6) not null default 0,
  raw_signal_id       uuid references public.raw_signals (id) on delete set null,
  lead_id             uuid references public.leads (id) on delete set null,
  actor_id            uuid references public.team_members (id) on delete set null
);
create index ai_usage_created_idx on public.ai_usage (created_at desc);

create view public.ai_usage_monthly
with (security_invoker = true) as
select
  date_trunc('month', created_at)::date as month,
  model,
  purpose,
  count(*)::integer                      as calls,
  sum(input_tokens)::bigint              as input_tokens,
  sum(output_tokens)::bigint             as output_tokens,
  sum(cost_usd)::numeric(12, 4)          as cost_usd
from public.ai_usage
group by 1, 2, 3;

-- ---------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------
create trigger set_updated_at before update on public.team_members    for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.icps            for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.sources         for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.companies       for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.contacts        for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.leads           for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.tasks           for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.outreach_drafts for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.settings        for each row execute function public.set_updated_at();

-- >>> migrations/20261208000002_security.sql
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

-- >>> migrations/20261208000003_automation.sql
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

-- >>> migrations/20261209000001_team_admin.sql
-- =====================================================================
-- Team management from the portal: invites carry the person's name, so
-- the member row gets it whether they first sign in with a password the
-- admin set or with an email link.
-- =====================================================================

alter table public.team_invites add column if not exists full_name text
  check (full_name is null or char_length(full_name) between 1 and 80);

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
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(invite.full_name, ''),
      initcap(split_part(new.email, '@', 1))
    ),
    invite.role
  )
  on conflict (id) do nothing;

  update public.team_invites set accepted_at = now() where email = invite.email;
  return new;
end;
$$;

revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;

-- >>> migrations/20261210000001_pipeline.sql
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

-- >>> migrations/20261211000001_outreach.sql
-- =====================================================================
-- Phase 4: outreach tracking, follow-ups and message templates.
--
--  * outreach_messages     – every message a rep sends, from the portal or outside it
--                            (e.g. a LinkedIn DM sent from the rep's own account).
--  * outreach_templates    – reusable messages per business type, with their AI score.
--  * leads.outcome …       – how the lead answered: positive, meeting, later,
--                            not interested, do not continue, no response, wrong person.
--  * record_outreach()     – logs a message, moves the lead to Contacted and schedules
--                            the next follow-up task (day 3, then day 7 by default).
--  * record_response()     – logs the answer, stops the follow-ups and moves the lead on.
--  * add_outside_outreach()– someone you pitched outside the portal becomes a lead
--                            (or joins the existing lead for that company).
--  * move_lead()           – Pipeline drag & drop; leaving "waiting for a reply" stops follow-ups.
--  * team_members.preferences – saved lead views and other per-person choices.
-- Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Lead outcome + outreach counters (denormalised for the table, board and analytics)
-- ---------------------------------------------------------------------
alter table public.leads add column if not exists outcome text
  check (outcome is null or outcome in ('positive', 'meeting', 'later', 'not_interested', 'do_not_continue', 'no_response', 'wrong_contact'));
alter table public.leads add column if not exists outcome_at timestamptz;
alter table public.leads add column if not exists outcome_platform text
  check (outcome_platform is null or outcome_platform in ('linkedin', 'email', 'whatsapp', 'phone', 'instagram', 'facebook', 'x', 'other'));
alter table public.leads add column if not exists outcome_note text
  check (outcome_note is null or char_length(outcome_note) <= 2000);
alter table public.leads add column if not exists outreach_count integer not null default 0;
alter table public.leads add column if not exists last_outreach_at timestamptz;
alter table public.leads add column if not exists last_outreach_platform text
  check (last_outreach_platform is null or last_outreach_platform in ('linkedin', 'email', 'whatsapp', 'phone', 'instagram', 'facebook', 'x', 'other'));

create index if not exists leads_follow_up_idx on public.leads (next_follow_up_at) where next_follow_up_at is not null;
create index if not exists leads_outcome_idx on public.leads (outcome, outcome_at desc) where outcome is not null;
create index if not exists leads_last_activity_idx on public.leads (last_activity_at desc nulls last);

-- Contacts a rep types in themselves (e.g. an email the person gave them).
alter table public.contacts drop constraint if exists contacts_email_status_check;
alter table public.contacts add constraint contacts_email_status_check
  check (email_status in ('public', 'guessed', 'mx_valid', 'unknown', 'provided'));

-- Per-person preferences (saved lead views…). Members may edit their own row already.
alter table public.team_members add column if not exists preferences jsonb not null default '{}'::jsonb;

-- AI message reviews get their own line on the cost meter.
alter table public.ai_usage drop constraint if exists ai_usage_purpose_check;
alter table public.ai_usage add constraint ai_usage_purpose_check
  check (purpose in ('classify', 'enrich', 'draft', 'review', 'other'));

-- ---------------------------------------------------------------------
-- Message templates (per business type / ICP), scored by AI
-- ---------------------------------------------------------------------
create table if not exists public.outreach_templates (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 120),
  platform      text not null check (platform in ('linkedin', 'email', 'whatsapp', 'phone', 'instagram', 'facebook', 'x', 'other')),
  step          smallint not null default 1 check (step between 1 and 10),   -- 1 = first message, 2 = follow-up 1…
  icp_id        uuid references public.icps (id) on delete set null,          -- the business it is written for
  subject       text check (subject is null or char_length(subject) <= 300),
  body          text not null check (char_length(body) between 1 and 5000),
  review        jsonb,                                                        -- last AI / rules review
  review_score  smallint check (review_score is null or review_score between 0 and 100),
  reviewed_at   timestamptz,
  uses          integer not null default 0,
  is_archived   boolean not null default false,
  created_by    uuid references public.team_members (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists outreach_templates_list_idx on public.outreach_templates (is_archived, platform, step);

drop trigger if exists set_updated_at on public.outreach_templates;
create trigger set_updated_at before update on public.outreach_templates
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Outreach log: one row per message / call
-- ---------------------------------------------------------------------
create table if not exists public.outreach_messages (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references public.leads (id) on delete cascade,
  contact_id      uuid references public.contacts (id) on delete set null,
  sent_by         uuid references public.team_members (id) on delete set null,
  platform        text not null check (platform in ('linkedin', 'email', 'whatsapp', 'phone', 'instagram', 'facebook', 'x', 'other')),
  action          text not null default 'message' check (action in ('message', 'connection_request', 'call')),
  step            smallint not null default 1 check (step between 1 and 50),  -- 1 = first message, 2 = follow-up 1…
  recipient_name  text check (recipient_name is null or char_length(recipient_name) <= 120),
  recipient_role  text check (recipient_role is null or char_length(recipient_role) <= 120),
  subject         text check (subject is null or char_length(subject) <= 300),
  message         text check (message is null or char_length(message) <= 8000),
  sent_at         timestamptz not null default now(),
  logged_outside  boolean not null default false,  -- sent from the rep's own account, logged here afterwards
  template_id     uuid references public.outreach_templates (id) on delete set null,
  ai_score        smallint check (ai_score is null or ai_score between 0 and 100),
  created_at      timestamptz not null default now()
);
create index if not exists outreach_messages_lead_idx on public.outreach_messages (lead_id, sent_at desc);
create index if not exists outreach_messages_sender_idx on public.outreach_messages (sent_by, sent_at desc);
create index if not exists outreach_messages_sent_idx on public.outreach_messages (sent_at desc);

-- Why a follow-up task exists: 'no_reply' = still waiting for an answer (stops when they reply),
-- 'next_step' = a reminder set when recording their answer. Null = a task someone added by hand.
alter table public.tasks add column if not exists reason text
  check (reason is null or reason in ('no_reply', 'next_step'));

create index if not exists tasks_open_follow_up_idx on public.tasks (lead_id)
  where status = 'open' and kind = 'follow_up';
create index if not exists tasks_status_due_idx on public.tasks (status, due_at);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.outreach_messages enable row level security;
alter table public.outreach_templates enable row level security;
revoke all on public.outreach_messages from anon;
revoke all on public.outreach_templates from anon;

drop policy if exists "team can read outreach" on public.outreach_messages;
create policy "team can read outreach" on public.outreach_messages
  for select to authenticated using ((select public.is_team_member()));
-- Writes go through record_outreach() so the lead, follow-ups and log stay in step;
-- the author (or a manager) may still fix a typo or delete a mistaken entry.
drop policy if exists "author or manager edits outreach" on public.outreach_messages;
create policy "author or manager edits outreach" on public.outreach_messages
  for update to authenticated
  using ((select public.is_manager()) or sent_by = (select auth.uid()))
  with check ((select public.is_manager()) or sent_by = (select auth.uid()));
drop policy if exists "author or manager deletes outreach" on public.outreach_messages;
create policy "author or manager deletes outreach" on public.outreach_messages
  for delete to authenticated
  using ((select public.is_manager()) or sent_by = (select auth.uid()));

drop policy if exists "team can read templates" on public.outreach_templates;
create policy "team can read templates" on public.outreach_templates
  for select to authenticated using ((select public.is_team_member()));
drop policy if exists "team creates templates" on public.outreach_templates;
create policy "team creates templates" on public.outreach_templates
  for insert to authenticated
  with check ((select public.is_team_member()) and created_by = (select auth.uid()));
drop policy if exists "author or manager edits template" on public.outreach_templates;
create policy "author or manager edits template" on public.outreach_templates
  for update to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()))
  with check ((select public.is_team_member()));
drop policy if exists "author or manager deletes template" on public.outreach_templates;
create policy "author or manager deletes template" on public.outreach_templates
  for delete to authenticated
  using ((select public.is_manager()) or created_by = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Lead guard: a back-dated first touch (outreach logged afterwards) keeps its real date.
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
      new.first_touch_at := coalesce(new.first_touch_at, now());
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Shared checks for the outreach functions
-- ---------------------------------------------------------------------
create or replace function public.outreach_platform_label(p_platform text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_platform
    when 'linkedin' then 'LinkedIn' when 'email' then 'Email' when 'whatsapp' then 'WhatsApp'
    when 'phone' then 'Phone' when 'instagram' then 'Instagram' when 'facebook' then 'Facebook'
    when 'x' then 'X' else 'Other' end
$$;

-- The caller may work this lead: a manager, or the owner, or anyone while it is unowned.
create or replace function public.assert_can_work_lead(p_lead public.leads)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner text;
begin
  if auth.uid() is null or not public.is_team_member() then
    raise exception 'MADVERT_NOT_SIGNED_IN: Sign in to log outreach' using errcode = '42501';
  end if;
  if p_lead.is_dnc and not public.is_manager() then
    raise exception 'MADVERT_DNC: This lead is on the Do-Not-Contact list' using errcode = '42501';
  end if;
  if p_lead.owner_id is not null and p_lead.owner_id <> auth.uid() and not public.is_manager() then
    select coalesce(full_name, email) into v_owner from public.team_members where id = p_lead.owner_id;
    raise exception 'MADVERT_NOT_OWNER: % is working this lead. Ask a manager to reassign it.', coalesce(v_owner, 'Another rep')
      using errcode = '42501';
  end if;
end;
$$;

-- When the next follow-up is due after the step-th message. days = settings.follow_up.days_after_first_touch.
-- Due on day days[n] after the first touch, but never sooner than the usual gap after the message just sent.
-- After the last scheduled follow-up: one "last check" reminder, then nothing.
create or replace function public.next_follow_up_due(
  p_first_touch timestamptz,
  p_sent_at timestamptz,
  p_step integer,
  p_days integer[]
)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  n integer := coalesce(array_length(p_days, 1), 0);
  gap integer;
begin
  if n = 0 or p_step < 1 then
    return null;
  end if;
  if p_step <= n then
    gap := case when p_step = 1 then p_days[1] else greatest(1, p_days[p_step] - p_days[p_step - 1]) end;
    return greatest(p_first_touch + make_interval(days => p_days[p_step]), p_sent_at + make_interval(days => gap));
  end if;
  if p_step = n + 1 then
    gap := case when n = 1 then p_days[1] else greatest(1, p_days[n] - p_days[n - 1]) end;
    return p_sent_at + make_interval(days => gap);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- record_outreach: log a sent message and schedule the next follow-up.
-- p_follow_up_days: null = the team schedule, 0 = no reminder, N = remind me in N days.
-- ---------------------------------------------------------------------
create or replace function public.record_outreach(
  p_lead_id uuid,
  p_platform text,
  p_action text default 'message',
  p_message text default null,
  p_subject text default null,
  p_contact_id uuid default null,
  p_recipient_name text default null,
  p_recipient_role text default null,
  p_sent_at timestamptz default null,
  p_outside boolean default false,
  p_follow_up_days integer default null,
  p_template_id uuid default null,
  p_ai_score integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_lead public.leads%rowtype;
  v_sent_at timestamptz := coalesce(p_sent_at, now());
  v_step integer;
  v_first_touch timestamptz;
  v_days integer[];
  v_due timestamptz;
  v_message_id uuid;
  v_task_id uuid;
  v_name text;
  v_owner uuid;
  v_status public.lead_status;
  v_outcome text;
begin
  select * into v_lead from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'MADVERT_NOT_FOUND: Lead not found' using errcode = 'P0002';
  end if;
  perform public.assert_can_work_lead(v_lead);

  if v_lead.outcome = 'do_not_continue' then
    raise exception 'MADVERT_STOPPED: They asked not to be contacted again' using errcode = '42501';
  end if;
  if v_sent_at > now() + interval '1 hour' then
    raise exception 'MADVERT_INVALID: The sent date can''t be in the future' using errcode = '22023';
  end if;
  if v_sent_at < now() - interval '365 days' then
    raise exception 'MADVERT_INVALID: The sent date is more than a year ago' using errcode = '22023';
  end if;
  if p_contact_id is not null and not exists (
    select 1 from public.contacts c where c.id = p_contact_id
      and (v_lead.company_id is null or c.company_id is not distinct from v_lead.company_id)
  ) then
    raise exception 'MADVERT_INVALID: That person is not part of this company' using errcode = '22023';
  end if;

  select count(*) + 1 into v_step from public.outreach_messages where lead_id = p_lead_id;

  if p_recipient_name is null and p_contact_id is not null then
    select full_name, coalesce(p_recipient_role, role) into p_recipient_name, p_recipient_role
    from public.contacts where id = p_contact_id;
  end if;

  insert into public.outreach_messages (
    lead_id, contact_id, sent_by, platform, action, step, recipient_name, recipient_role,
    subject, message, sent_at, logged_outside, template_id, ai_score
  ) values (
    p_lead_id, p_contact_id, uid, p_platform, coalesce(p_action, 'message'), v_step,
    nullif(trim(p_recipient_name), ''), nullif(trim(p_recipient_role), ''),
    nullif(trim(p_subject), ''), nullif(trim(p_message), ''), v_sent_at, coalesce(p_outside, false),
    p_template_id, p_ai_score
  )
  returning id into v_message_id;

  if p_template_id is not null then
    update public.outreach_templates set uses = uses + 1 where id = p_template_id;
  end if;

  v_first_touch := least(coalesce(v_lead.first_touch_at, v_sent_at), v_sent_at);
  v_owner := coalesce(v_lead.owner_id, uid);
  v_status := case when v_lead.status in ('new', 'researching') then 'contacted'::public.lead_status else v_lead.status end;
  -- A new message after "no response" re-opens the conversation.
  v_outcome := case when v_lead.outcome = 'no_response' then null else v_lead.outcome end;

  -- Follow-ups run only while we are waiting for an answer.
  if p_follow_up_days is not null then
    v_due := case when p_follow_up_days > 0 then v_sent_at + make_interval(days => least(p_follow_up_days, 365)) end;
  elsif v_outcome is null and v_status in ('contacted', 'connected') then
    select case when jsonb_typeof(s.value -> 'days_after_first_touch') = 'array'
                then array(select d::integer from jsonb_array_elements_text(s.value -> 'days_after_first_touch') d
                           where d ~ '^[0-9]{1,3}$' and d::integer between 1 and 365 order by d::integer)
           end
      into v_days
      from public.settings s where s.key = 'follow_up';
    v_due := public.next_follow_up_due(v_first_touch, v_sent_at, v_step, coalesce(v_days, '{3,7}'));
  end if;
  -- A follow-up already in the past (a message logged long after it was sent) is due now.
  if v_due is not null and v_due < now() then
    v_due := now();
  end if;

  -- The message just sent answers any open follow-up reminder for this lead.
  update public.tasks
     set status = 'done', completed_at = now()
   where lead_id = p_lead_id and kind = 'follow_up' and status = 'open';

  v_name := coalesce(nullif(trim(p_recipient_name), ''), v_lead.person_name, v_lead.company_name, 'this lead');
  if v_due is not null then
    insert into public.tasks (lead_id, assignee_id, created_by, kind, reason, title, notes, due_at)
    values (
      p_lead_id, v_owner, uid, 'follow_up', 'no_reply',
      left(case
        when v_step > coalesce(array_length(v_days, 1), 99) then format('Last check: no reply from %s?', v_name)
        else format('Follow up with %s on %s', v_name, public.outreach_platform_label(p_platform))
      end, 200),
      format('No reply yet to message %s sent %s. If they answered, record the response instead.',
             v_step, to_char(v_sent_at at time zone 'UTC', 'DD Mon YYYY')),
      v_due
    )
    returning id into v_task_id;
  end if;

  update public.leads
     set status = v_status,
         owner_id = v_owner,
         first_touch_at = v_first_touch,
         outcome = v_outcome,
         outreach_count = outreach_count + 1,
         last_outreach_at = greatest(coalesce(last_outreach_at, v_sent_at), v_sent_at),
         last_outreach_platform = p_platform,
         last_activity_at = now(),
         next_follow_up_at = v_due
   where id = p_lead_id;

  insert into public.lead_events (lead_id, actor_id, type, to_value, payload)
  values (p_lead_id, uid, 'outreach_sent', p_platform,
          jsonb_build_object('message_id', v_message_id, 'step', v_step, 'action', coalesce(p_action, 'message'),
                             'outside', coalesce(p_outside, false), 'recipient', v_name,
                             'sent_at', v_sent_at, 'next_follow_up_at', v_due));

  return jsonb_build_object('message_id', v_message_id, 'step', v_step, 'next_follow_up_at', v_due,
                            'task_id', v_task_id, 'status', v_status);
end;
$$;

-- ---------------------------------------------------------------------
-- record_response: what the lead answered. Stops the follow-ups.
-- p_follow_up_days: optional reminder (e.g. "check back in 30 days" for "later").
-- p_opt_out: they asked us to stop → Do-Not-Contact list + hidden everywhere.
-- ---------------------------------------------------------------------
create or replace function public.record_response(
  p_lead_id uuid,
  p_outcome text,
  p_platform text default null,
  p_note text default null,
  p_follow_up_days integer default null,
  p_opt_out boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_lead public.leads%rowtype;
  v_status public.lead_status;
  v_rank integer;
  v_target public.lead_status;
  v_due timestamptz;
  v_task_id uuid;
  v_name text;
  v_domain text;
  v_dnc integer := 0;
begin
  if p_outcome not in ('positive', 'meeting', 'later', 'not_interested', 'do_not_continue', 'no_response', 'wrong_contact') then
    raise exception 'MADVERT_INVALID: Unknown response type' using errcode = '22023';
  end if;
  select * into v_lead from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'MADVERT_NOT_FOUND: Lead not found' using errcode = 'P0002';
  end if;
  perform public.assert_can_work_lead(v_lead);

  v_rank := array_position(
    array['new', 'researching', 'contacted', 'connected', 'replied', 'meeting_booked', 'proposal', 'won']::public.lead_status[],
    v_lead.status);
  v_target := case p_outcome
    when 'positive' then 'replied'
    when 'later' then 'replied'
    when 'meeting' then 'meeting_booked'
    when 'not_interested' then 'lost'
    when 'no_response' then 'lost'
    when 'do_not_continue' then 'not_a_fit'
    when 'wrong_contact' then 'researching'
  end::public.lead_status;

  v_status := case
    when v_lead.status = 'won' then 'won'::public.lead_status
    -- Good news only ever moves a lead forward (a proposal stays a proposal).
    when p_outcome in ('positive', 'later', 'meeting') then
      case when v_rank is not null and v_rank >= array_position(
             array['new', 'researching', 'contacted', 'connected', 'replied', 'meeting_booked', 'proposal', 'won']::public.lead_status[],
             v_target)
           then v_lead.status else v_target end
    when p_outcome = 'wrong_contact' then
      case when v_lead.status in ('new', 'contacted', 'connected') then v_target else v_lead.status end
    else v_target
  end;

  update public.tasks
     set status = 'skipped', completed_at = now()
   where lead_id = p_lead_id and kind = 'follow_up' and status = 'open';

  v_name := coalesce(v_lead.person_name, v_lead.company_name, 'this lead');
  if coalesce(p_follow_up_days, 0) > 0 and p_outcome not in ('not_interested', 'do_not_continue', 'no_response') then
    v_due := now() + make_interval(days => least(p_follow_up_days, 365));
    insert into public.tasks (lead_id, assignee_id, created_by, kind, reason, title, notes, due_at)
    values (
      p_lead_id, coalesce(v_lead.owner_id, uid), uid, 'follow_up', 'next_step',
      left(case p_outcome
        when 'later' then format('Check back with %s', v_name)
        when 'meeting' then format('Prepare for the meeting with %s', v_name)
        when 'wrong_contact' then format('Find the right person at %s', coalesce(v_lead.company_name, v_name))
        else format('Next step with %s', v_name)
      end, 200),
      nullif(trim(p_note), ''),
      v_due
    )
    returning id into v_task_id;
  end if;

  update public.leads
     set outcome = p_outcome,
         outcome_at = now(),
         outcome_platform = coalesce(p_platform, v_lead.last_outreach_platform),
         outcome_note = nullif(trim(p_note), ''),
         status = v_status,
         owner_id = coalesce(owner_id, uid),
         last_activity_at = now(),
         next_follow_up_at = v_due
   where id = p_lead_id;

  insert into public.lead_events (lead_id, actor_id, type, from_value, to_value, payload)
  values (p_lead_id, uid, 'response_logged', v_lead.outcome, p_outcome,
          jsonb_build_object('platform', coalesce(p_platform, v_lead.last_outreach_platform),
                             'note', nullif(trim(p_note), ''), 'opt_out', coalesce(p_opt_out, false)));

  -- Opt-out: honour it everywhere, for every lead of this company.
  if coalesce(p_opt_out, false) then
    select c.domain into v_domain from public.companies c where c.id = v_lead.company_id;
    if v_domain is not null then
      insert into public.dnc_list (kind, value, reason, added_by)
      values ('domain', v_domain, 'Asked not to be contacted', uid)
      on conflict (kind, value) do nothing;
      get diagnostics v_dnc = row_count;
    end if;
    insert into public.dnc_list (kind, value, reason, added_by)
    select 'email', lower(c.email), 'Asked not to be contacted', uid
    from public.contacts c
    where c.email is not null
      and (c.id = v_lead.primary_contact_id or (v_domain is null and c.company_id = v_lead.company_id))
    on conflict (kind, value) do nothing;
    update public.leads
       set is_dnc = true
     where id = p_lead_id or (v_lead.company_id is not null and company_id = v_lead.company_id);
  end if;

  return jsonb_build_object('status', v_status, 'task_id', v_task_id, 'next_follow_up_at', v_due,
                            'opted_out', coalesce(p_opt_out, false));
end;
$$;

-- ---------------------------------------------------------------------
-- move_lead: Pipeline stage change. Once a lead has answered (or is closed) the
-- "no reply yet" reminders stop.
-- ---------------------------------------------------------------------
create or replace function public.move_lead(p_lead_id uuid, p_status public.lead_status)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_closed integer := 0;
begin
  select * into v_lead from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'MADVERT_NOT_FOUND: Lead not found' using errcode = 'P0002';
  end if;
  perform public.assert_can_work_lead(v_lead);

  if p_status in ('replied', 'meeting_booked', 'proposal', 'won', 'lost', 'not_a_fit') then
    -- Closed deals stop every reminder; an answer stops only the "no reply yet" ones.
    update public.tasks
       set status = 'skipped', completed_at = now()
     where lead_id = p_lead_id and kind = 'follow_up' and status = 'open'
       and (p_status in ('won', 'lost', 'not_a_fit') or reason = 'no_reply');
    get diagnostics v_closed = row_count;
  end if;

  update public.leads
     set status = p_status,
         owner_id = coalesce(owner_id, auth.uid()),
         next_follow_up_at = case
           when p_status in ('won', 'lost', 'not_a_fit') then null
           when v_closed > 0 then (select min(t.due_at) from public.tasks t
                                   where t.lead_id = p_lead_id and t.kind = 'follow_up' and t.status = 'open')
           else next_follow_up_at end
   where id = p_lead_id;

  return jsonb_build_object('status', p_status, 'follow_ups_closed', v_closed);
end;
$$;

-- ---------------------------------------------------------------------
-- add_outside_outreach: "I pitched the founder of X on LinkedIn" → company + person +
-- lead (or the company's existing lead) + the logged message, in one step.
-- ---------------------------------------------------------------------
create or replace function public.add_outside_outreach(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_person text := nullif(trim(p ->> 'person_name'), '');
  v_company_name text := nullif(trim(p ->> 'company_name'), '');
  v_domain text := nullif(lower(trim(p ->> 'company_domain')), '');
  v_email text := nullif(lower(trim(p ->> 'email')), '');
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9]', '', 'g'), '');
  v_linkedin text := nullif(trim(p ->> 'linkedin_url'), '');
  v_company_id uuid;
  v_contact_id uuid;
  v_lead public.leads%rowtype;
  v_created boolean := false;
  v_result jsonb;
  v_icp uuid := nullif(p ->> 'icp_id', '')::uuid;
begin
  if uid is null or not public.is_team_member() then
    raise exception 'MADVERT_NOT_SIGNED_IN: Sign in to log outreach' using errcode = '42501';
  end if;
  if v_person is null or v_company_name is null then
    raise exception 'MADVERT_INVALID: Add the person''s name and their company' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.dnc_list d
    where (d.kind = 'domain' and v_domain is not null and (v_domain = d.value or v_domain like '%.' || d.value))
       or (d.kind = 'email' and v_email is not null and d.value = v_email)
       or (d.kind = 'phone' and v_phone is not null and regexp_replace(d.value, '[^0-9]', '', 'g') = v_phone)
  ) then
    raise exception 'MADVERT_DNC: This company or person is on the Do-Not-Contact list' using errcode = '42501';
  end if;

  -- Company: by domain, else by name.
  if v_domain is not null then
    select id into v_company_id from public.companies where domain = v_domain;
  end if;
  if v_company_id is null then
    select id into v_company_id from public.companies
    where normalized_name = lower(regexp_replace(v_company_name, '[^[:alnum:]]+', '', 'g'))
    order by (domain is not null) desc, created_at
    limit 1;
  end if;
  if v_company_id is null then
    insert into public.companies (name, domain, website, country, city, linkedin_url)
    values (v_company_name, v_domain, nullif(trim(p ->> 'company_website'), ''),
            nullif(upper(trim(p ->> 'country')), ''), nullif(trim(p ->> 'city'), ''),
            nullif(trim(p ->> 'company_linkedin_url'), ''))
    returning id into v_company_id;
  else
    update public.companies c
       set domain = coalesce(c.domain, case when not exists (select 1 from public.companies o where o.domain = v_domain) then v_domain end),
           website = coalesce(c.website, nullif(trim(p ->> 'company_website'), '')),
           country = coalesce(c.country, nullif(upper(trim(p ->> 'country')), '')),
           city = coalesce(c.city, nullif(trim(p ->> 'city'), ''))
     where c.id = v_company_id;
  end if;

  -- Person: same LinkedIn profile or same name at this company.
  select id into v_contact_id from public.contacts
  where company_id = v_company_id
    and ((v_linkedin is not null and linkedin_url = v_linkedin) or lower(full_name) = lower(v_person))
  order by (linkedin_url = v_linkedin) desc nulls last
  limit 1;
  if v_contact_id is null then
    insert into public.contacts (company_id, full_name, role, is_decision_maker, email, email_status, phone,
                                 linkedin_url, linkedin_confidence, data_source)
    values (v_company_id, v_person, nullif(trim(p ->> 'person_role'), ''),
            coalesce((p ->> 'is_decision_maker')::boolean, false),
            v_email, case when v_email is null then 'unknown' else 'provided' end,
            nullif(trim(p ->> 'phone'), ''),
            v_linkedin, case when v_linkedin ~* 'linkedin\.com/in/' then 'exact' end,
            'Added by your team (outreach outside the portal)')
    returning id into v_contact_id;
  else
    update public.contacts c
       set role = coalesce(c.role, nullif(trim(p ->> 'person_role'), '')),
           email = coalesce(c.email, v_email),
           email_status = case when c.email is null and v_email is not null then 'provided' else c.email_status end,
           phone = coalesce(c.phone, nullif(trim(p ->> 'phone'), '')),
           linkedin_url = case when c.linkedin_confidence = 'exact' then c.linkedin_url else coalesce(v_linkedin, c.linkedin_url) end,
           linkedin_confidence = case when c.linkedin_confidence = 'exact' then 'exact'
                                      when v_linkedin ~* 'linkedin\.com/in/' then 'exact' else c.linkedin_confidence end,
           is_decision_maker = c.is_decision_maker or coalesce((p ->> 'is_decision_maker')::boolean, false)
     where c.id = v_contact_id;
  end if;

  -- Lead: the company's most recent lead, else a new one owned by the rep.
  select * into v_lead from public.leads
  where company_id = v_company_id and not is_dnc
  order by created_at desc
  limit 1;
  if not found then
    if exists (select 1 from public.leads where company_id = v_company_id and is_dnc) then
      raise exception 'MADVERT_DNC: This company is on the Do-Not-Contact list' using errcode = '42501';
    end if;
    insert into public.leads (
      company_id, primary_contact_id, icp_id, company_name, person_name, person_role, country, city,
      intent_type, intent_score, urgency, lead_score, score_tier, score_breakdown, summary,
      source_kind, source_url, channels, owner_id, status
    ) values (
      v_company_id, v_contact_id, v_icp, v_company_name, v_person, nullif(trim(p ->> 'person_role'), ''),
      nullif(upper(trim(p ->> 'country')), ''), nullif(trim(p ->> 'city'), ''),
      'other', least(100, greatest(0, coalesce((p ->> 'intent_score')::integer, 50))), 'medium',
      least(100, greatest(0, coalesce((p ->> 'lead_score')::integer, 50))),
      coalesce(nullif(p ->> 'score_tier', ''), 'warm')::public.score_tier,
      coalesce(p -> 'score_breakdown', '{}'::jsonb),
      coalesce(nullif(trim(p ->> 'note'), ''), 'Prospect our team reached out to directly.'),
      'outreach', v_linkedin,
      case when jsonb_typeof(p -> 'channels') = 'array'
           then array(select jsonb_array_elements_text(p -> 'channels')) else '{}'::text[] end,
      uid, 'new'
    )
    returning * into v_lead;
    v_created := true;
  else
    update public.leads l
       set primary_contact_id = coalesce(l.primary_contact_id, v_contact_id),
           person_name = coalesce(l.person_name, v_person),
           person_role = coalesce(l.person_role, nullif(trim(p ->> 'person_role'), '')),
           icp_id = coalesce(l.icp_id, v_icp)
     where l.id = v_lead.id;
  end if;

  v_result := public.record_outreach(
    v_lead.id,
    coalesce(nullif(p ->> 'platform', ''), 'linkedin'),
    coalesce(nullif(p ->> 'action', ''), 'message'),
    p ->> 'message',
    p ->> 'subject',
    v_contact_id,
    v_person,
    nullif(trim(p ->> 'person_role'), ''),
    coalesce(nullif(p ->> 'sent_at', '')::timestamptz, now()),
    true,
    nullif(p ->> 'follow_up_days', '')::integer,
    nullif(p ->> 'template_id', '')::uuid,
    nullif(p ->> 'ai_score', '')::integer
  );

  return v_result || jsonb_build_object('lead_id', v_lead.id, 'company_id', v_company_id,
                                        'contact_id', v_contact_id, 'created_lead', v_created);
end;
$$;

-- ---------------------------------------------------------------------
-- Who may call what. The functions check the caller themselves.
-- ---------------------------------------------------------------------
revoke execute on function public.assert_can_work_lead(public.leads) from public, anon, authenticated;
grant execute on function public.assert_can_work_lead(public.leads) to service_role;

revoke execute on function public.record_outreach(uuid, text, text, text, text, uuid, text, text, timestamptz, boolean, integer, uuid, integer) from public, anon;
revoke execute on function public.record_response(uuid, text, text, text, integer, boolean) from public, anon;
revoke execute on function public.move_lead(uuid, public.lead_status) from public, anon;
revoke execute on function public.add_outside_outreach(jsonb) from public, anon;
grant execute on function public.record_outreach(uuid, text, text, text, text, uuid, text, text, timestamptz, boolean, integer, uuid, integer) to authenticated, service_role;
grant execute on function public.record_response(uuid, text, text, text, integer, boolean) to authenticated, service_role;
grant execute on function public.move_lead(uuid, public.lead_status) to authenticated, service_role;
grant execute on function public.add_outside_outreach(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Realtime: the outreach log updates open Outreach pages.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'outreach_messages'
     ) then
    alter publication supabase_realtime add table public.outreach_messages;
  end if;
end;
$$;

-- >>> seed.sql
-- =====================================================================
-- Seed data: starting ICPs, source connectors and default settings.
-- Optional in production: the portal adds the same starter data itself
-- when it finds an empty ICP list.
-- Safe to run more than once (upserts). Everything here is editable
-- later from Settings in the portal.
-- =====================================================================

-- ---------------------------------------------------------------------
-- ICPs: Madvert Labs' six ICPs from the ICP playbook. The app adds the
-- same six by itself when a database has no ICPs (src/lib/setup/
-- starter-data.ts); a unit test keeps the two lists in step.
-- ---------------------------------------------------------------------
insert into public.icps
  (slug, name, geography, countries, cities, industry_keywords, intent_keywords, negative_keywords, description, color, sort_order)
values
(
  'real-estate',
  'Real Estate',
  'Dubai / UAE, UK & USA',
  '{AE,GB,US}',
  array['Dubai', 'Abu Dhabi', 'Sharjah', 'Ras Al Khaimah', 'London', 'Manchester'],
  array['real estate', 'real estate agency', 'real estate brokerage', 'brokerage', 'broker', 'property developer', 'developer', 'off-plan', 'off plan', 'realtor', 'real estate agent', 'estate agent', 'letting agent', 'property management', 'rera'],
  array['need real estate leads', 'buyer leads', 'investor leads', 'seller leads', 'listing leads', 'off-plan leads', 'unqualified leads', 'unqualified inquiries', 'leads not converting', 'portal leads too expensive', 'property finder leads', 'bayut leads', 'zillow leads', 'rightmove leads', 'facebook ads real estate', 'meta ads for real estate', 'real estate marketing agency', 'lead generation real estate', 'crm for real estate', 'follow up system', 'hiring performance marketer', 'digital marketing manager real estate', 'cost per lead', 'recommend an agency'],
  array['looking to buy', 'looking to rent', 'apartment for rent', 'room for rent', 'tenant', 'my landlord', 'golden visa', 'hire me', 'open to work', 'for hire', 'we offer', 'our agency', 'job seeker'],
  'Established real estate brokerages, agencies and developers (5–100+ staff, $2k–$20k+/month budget) in Dubai/UAE, the UK and the USA. Pain: unqualified inquiries, agents'' time wasted, inconsistent investor flow, poor CRM. We offer end-to-end buyer and investor acquisition: ads, landing pages, qualification and CRM.',
  '#0ea5a4',
  1
),
(
  'interior-design',
  'Interior Design & Fit-Out',
  'Dubai / UAE, USA & UK',
  '{AE,US,GB}',
  array['Dubai', 'Abu Dhabi', 'Sharjah', 'London'],
  array['interior design', 'interior designer', 'interior design firm', 'interior design studio', 'fit-out', 'fitout', 'fit out', 'joinery', 'design studio', 'villa renovation', 'office fit out', 'turnkey interiors', 'kitchen design', 'design and build'],
  array['need clients', 'more clients for interior design', 'get more projects', 'project enquiries', 'low quality inquiries', 'referrals drying up', 'rely on referrals', 'portfolio not converting', 'marketing for interior design', 'instagram ads', 'facebook ads', 'meta ads', 'lead generation', 'recommend a marketing agency', 'hiring digital marketing', 'performance marketer', 'social media marketing manager', 'high-end clients', 'premium clients'],
  array['looking for an interior designer', 'need an interior designer for my', 'my apartment', 'my bedroom', 'hire me', 'open to work', 'internship', 'student', 'portfolio review', 'we offer', 'our agency', 'freelance designer available'],
  'Interior design and fit-out firms (5–100+ staff, $1.5k–$10k+/month budget) in Dubai/UAE, the USA and the UK. Pain: low-quality inquiries, dependence on referrals, inconsistent projects, a website that doesn''t convert. We offer premium client acquisition: branding, ads, landing pages and booking systems.',
  '#8b5cf6',
  2
),
(
  'solar',
  'Solar & Renewable Energy',
  'USA, UK & UAE',
  '{US,GB,AE}',
  '{}',
  array['solar', 'solar installer', 'solar installation', 'solar company', 'solar epc', 'residential solar', 'commercial solar', 'photovoltaic', 'pv installer', 'solar sales', 'solar panels', 'battery storage', 'renewable energy', 'ev charger installer'],
  array['need solar leads', 'solar leads', 'solar appointments', 'facebook ads for solar', 'meta ads for solar', 'solar marketing agency', 'lead generation for solar', 'media buyer', 'meta ads manager', 'paid social manager', 'lead generation specialist', 'cost per lead', 'leads are too expensive', 'bad leads', 'shared leads', 'exclusive solar leads', 'stop buying leads', 'appointment setting', 'recommend an agency'],
  array['hire me', 'open to work', 'looking for work', 'for hire', 'i am a freelancer', 'my services', 'we offer', 'our agency', 'dm me for leads', 'selling leads', 'should i go solar', 'quote for my house', 'my roof', 'diy solar', 'homeowner'],
  'Solar and renewable-energy companies (5–100+ staff, $2k–$15k+/month budget) in the USA, UK and UAE. Pain: expensive third-party leads, unqualified homeowners, high competition, inconsistent bookings. We offer exclusive lead-gen funnels, local SEO, paid ads, qualification and appointment booking.',
  '#e8a400',
  3
),
(
  'hvac-home-services',
  'HVAC & Home Improvement',
  'USA & UK',
  '{US,GB}',
  '{}',
  array['hvac', 'heating and cooling', 'air conditioning', 'ac repair', 'ac company', 'heat pump', 'boiler', 'gas engineer', 'plumbing company', 'plumber', 'roofing company', 'roofer', 'electrician', 'home improvement', 'remodeling', 'remodeling company', 'contractor', 'home services', 'garage door', 'windows and doors'],
  array['need more calls', 'need more jobs', 'booked jobs', 'slow season', 'seasonal demand', 'missed calls', 'google ads for hvac', 'local service ads', 'angi leads', 'homeadvisor leads', 'thumbtack leads', 'checkatrade leads', 'leads too expensive', 'lead generation for contractors', 'marketing agency for contractors', 'google business profile', 'call tracking', 'need more customers', 'recommend a marketing agency'],
  array['my ac', 'my furnace', 'my boiler', 'my house', 'homeowner', 'quote for my', 'diy', 'hire me', 'apprentice', 'looking for work', 'open to work', 'we offer', 'our agency'],
  'HVAC, plumbing, roofing and home-improvement companies (5–100+ staff, $1.5k–$15k+/month budget) in the USA and UK. Pain: inconsistent bookings, seasonal demand, poor local visibility, missed calls, reliance on third-party lead sites. We offer local acquisition: Google Ads, SEO, call tracking, CRM and missed-call automation.',
  '#ef4444',
  4
),
(
  'service-businesses',
  'Other Service Businesses',
  'UAE & GCC, USA & UK',
  '{AE,SA,QA,KW,BH,OM,US,GB}',
  array['Dubai', 'Abu Dhabi', 'Riyadh', 'Jeddah', 'Doha'],
  array['construction company', 'contracting company', 'maintenance company', 'facility management', 'cleaning company', 'consulting firm', 'consultancy', 'training institute', 'education company', 'academy', 'b2b', 'manufacturer', 'manufacturing company', 'logistics company', 'clinic', 'law firm', 'accounting firm'],
  array['inconsistent lead flow', 'need more clients', 'need more b2b leads', 'b2b lead generation', 'marketing agency', 'digital marketing agency', 'lead generation', 'sales pipeline', 'crm', 'marketing automation', 'no marketing team', 'weak online presence', 'hiring marketing manager', 'recommend an agency'],
  array['hire me', 'open to work', 'looking for a job', 'student', 'internship', 'for hire', 'we offer', 'our agency'],
  'Established service businesses (construction, education, consulting, maintenance, B2B manufacturing and similar) in the UAE/GCC, USA and UK. Pain: inconsistent lead flow, marketing and sales not aligned, weak positioning. We offer tailored B2B/B2C acquisition systems: ads, SEO, funnels, CRM and automation.',
  '#64748b',
  5
),
(
  'ecommerce-dtc',
  'eCommerce & DTC Brands',
  'UAE & GCC, USA & UK',
  '{AE,SA,QA,KW,BH,OM,US,GB}',
  '{}',
  array['ecommerce', 'e-commerce', 'ecom', 'dtc', 'direct to consumer', 'shopify store', 'shopify brand', 'online store', 'skincare brand', 'beauty brand', 'wellness brand', 'health brand', 'supplement brand', 'apparel brand', 'clothing brand', 'fashion brand', 'lifestyle brand'],
  array['high cac', 'cac too high', 'roas dropped', 'low roas', 'ads not converting', 'creative fatigue', 'conversion rate', 'low conversions', 'email flows', 'klaviyo', 'retention', 'scaling facebook ads', 'meta ads agency', 'media buyer', 'performance marketing agency', 'attribution', 'growth partner', 'recommend an agency'],
  array['dropshipping course', 'hire me', 'open to work', 'for hire', 'student', 'we offer', 'our agency', 'ugc creator available'],
  'eCommerce and DTC brands (health, skincare, wellness, lifestyle, apparel; $2k–$20k+/month budget) in the UAE/GCC, USA and UK. Pain: high CAC, low conversions, creative fatigue, weak retention, disconnected marketing. We offer full-funnel growth: ads, SEO, CRO, email flows, lifecycle and attribution.',
  '#ec4899',
  6
)
on conflict (slug) do update set
  name = excluded.name,
  geography = excluded.geography,
  countries = excluded.countries,
  cities = excluded.cities,
  industry_keywords = excluded.industry_keywords,
  intent_keywords = excluded.intent_keywords,
  negative_keywords = excluded.negative_keywords,
  description = excluded.description,
  color = excluded.color,
  sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------
-- Source connectors (Phase 2 switches them on once credentials exist)
-- ---------------------------------------------------------------------
insert into public.sources (kind, name, is_enabled, run_every_minutes, config) values
(
  'ai_search', 'AI web search', true, 180,
  jsonb_build_object('searches_per_run', 3, 'lookback_days', 7, 'icps', jsonb_build_array(), 'focus', '')
),
(
  'ai_jobs', 'AI job board search', true, 360,
  jsonb_build_object('searches_per_run', 3, 'lookback_days', 14, 'icps', jsonb_build_array(), 'focus', '',
                     'extra_sites', jsonb_build_array())
),
(
  'reddit', 'Reddit — ICP subreddits', false, 15,
  jsonb_build_object(
    'subreddits', jsonb_build_array('solar', 'SolarDIY', 'smallbusiness', 'Entrepreneur', 'PPC', 'FacebookAds',
                                    'marketing', 'forhire', 'realtors', 'RealEstate', 'dubai', 'UAE', 'InteriorDesign'),
    'forhire_hiring_only', true,
    'include_new_posts', true
  )
),
('google_alerts', 'Google Alerts', false, 15, jsonb_build_object('feeds', jsonb_build_array())),
('rss', 'Custom RSS / Atom feeds', false, 30, jsonb_build_object('feeds', jsonb_build_array())),
(
  'ats', 'Public job boards (Greenhouse / Lever / Ashby)', false, 120,
  jsonb_build_object(
    'greenhouse', jsonb_build_array(), 'lever', jsonb_build_array(), 'ashby', jsonb_build_array(),
    'title_keywords', jsonb_build_array('meta ads', 'media buyer', 'paid social', 'performance marketing',
                                        'lead generation', 'growth marketing', 'facebook ads')
  )
),
(
  'hackernews', 'Hacker News (Algolia)', false, 60,
  jsonb_build_object('queries', jsonb_build_array('need leads agency', 'facebook ads agency', 'who is hiring marketing'))
),
('x', 'X (Twitter) search — paid API', false, 30, jsonb_build_object('queries', jsonb_build_array(), 'feature_flag', false)),
('manual', 'Manual capture & bookmarklet', true, 1440, '{}'::jsonb)
on conflict (kind, name) do nothing;

-- ---------------------------------------------------------------------
-- Default settings
-- ---------------------------------------------------------------------
insert into public.settings (key, value, description) values
(
  'scoring',
  '{"tiers": {"hot": 75, "warm": 50}, "freshness_half_life_hours": 72, "min_freshness": 0.35,
    "contactability": {"none": 0.55, "per_channel": 0.1, "max": 1.0},
    "icp_fit": {"exact_geo": 1.0, "unknown_geo": 0.85, "wrong_geo": 0.4}}'::jsonb,
  'Lead score = intent × freshness × ICP fit × contactability. Tier thresholds are 0–100.'
),
(
  'ai',
  '{"classify_model": "claude-haiku-5-5", "draft_model": "claude-sonnet-5-5",
    "monthly_budget_usd": 25, "rules_only_mode": false, "min_intent_score": 55}'::jsonb,
  'Model names, monthly AI budget cap and rules-only fallback.'
),
(
  'daily_limits',
  '{"linkedin_requests": 20, "linkedin_messages": 50, "emails": 40, "whatsapp": 30, "calls": 60}'::jsonb,
  'Per-rep daily outreach limits that keep accounts inside platform limits.'
),
(
  'follow_up',
  '{"days_after_first_touch": [3, 7]}'::jsonb,
  'Automatic follow-up task schedule.'
),
(
  'notifications',
  '{"digest_enabled": true, "digest_hour_local": 8, "digest_timezone": "Asia/Dubai", "digest_top_n": 20,
    "instant_alert_min_score": 85, "channels": {"email": true, "slack": false, "telegram": false}}'::jsonb,
  'Morning digest and instant hot-lead alerts.'
),
(
  'brand',
  '{"name": "Madvert Labs", "tagline": "Digital Marketing & Growth Systems",
    "voice": "Friendly, direct and specific. Reference their exact post naturally, offer one concrete idea, no hype."}'::jsonb,
  'Brand name and voice used in AI outreach drafts and PDF reports.'
),
(
  'enrichment',
  '{"enabled": true, "guess_emails": true, "ai_people": true, "web_search": true,
    "max_searches_per_day": 10, "max_pages_per_site": 5}'::jsonb,
  'Contact enrichment from public company websites: email guesses, AI team-page reading, web search fallback and its daily cap.'
),
(
  'assignment',
  '{"mode": "manual", "lock_minutes": 120}'::jsonb,
  'Who gets new leads: manual (reps claim them) or round_robin (shared out among the reps covering each ICP). Lock length in minutes.'
)
on conflict (key) do nothing;

-- >>> migration history (lets the Supabase CLI / GitHub integration skip these)
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text not null primary key);
alter table supabase_migrations.schema_migrations add column if not exists statements text[];
alter table supabase_migrations.schema_migrations add column if not exists name text;
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261208000001', 'core_schema'),
  ('20261208000002', 'security'),
  ('20261208000003', 'automation'),
  ('20261209000001', 'team_admin'),
  ('20261210000001', 'pipeline'),
  ('20261211000001', 'outreach')
on conflict (version) do nothing;
