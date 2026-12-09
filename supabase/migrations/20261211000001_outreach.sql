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
