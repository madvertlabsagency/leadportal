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
