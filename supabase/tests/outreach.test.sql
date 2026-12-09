-- Database tests for Phase 4: outreach log, follow-up schedule, responses, outside outreach,
-- pipeline moves and templates. Runs after rls.test.sql (reuses its team members).
\set ON_ERROR_STOP 1

-- ---------------------------------------------------------------------
-- Fixtures (trusted)
-- ---------------------------------------------------------------------
insert into public.companies (id, name, domain) values
  ('40000000-0000-4000-8000-000000000001', 'Sunrise Solar', 'sunrise-solar.test'),
  ('40000000-0000-4000-8000-000000000002', 'Palm Interiors', 'palm-interiors.test');
insert into public.contacts (id, company_id, full_name, role, is_decision_maker, email, email_status) values
  ('41000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Dana Reyes', 'Founder', true,
   'dana@sunrise-solar.test', 'public');
insert into public.leads (id, source_kind, company_id, company_name, person_name, primary_contact_id, lead_score, score_tier) values
  ('50000000-0000-4000-8000-000000000001', 'rss', '40000000-0000-4000-8000-000000000001', 'Sunrise Solar', 'Dana Reyes',
   '41000000-0000-4000-8000-000000000001', 70, 'warm'),
  ('50000000-0000-4000-8000-000000000002', 'rss', '40000000-0000-4000-8000-000000000002', 'Palm Interiors', null, null, 60, 'warm');
-- rls.test.sql left SDR 2 as a deactivated manager: make them an active SDR again.
update public.team_members set role = 'sdr', is_active = true where id = '00000000-0000-0000-0000-000000000002';
insert into public.leads (id, source_kind, company_name, owner_id) values
  ('50000000-0000-4000-8000-000000000003', 'rss', 'Owned By SDR 2', '00000000-0000-0000-0000-000000000002');

do $$
begin
  assert public.next_follow_up_due('2026-01-01', '2026-01-01', 1, '{3,7}') = '2026-01-04'::timestamptz, 'first follow-up on day 3';
  assert public.next_follow_up_due('2026-01-01', '2026-01-04', 2, '{3,7}') = '2026-01-08'::timestamptz,
    'second follow-up on day 7, but at least 4 days after the first follow-up';
  assert public.next_follow_up_due('2026-01-01', '2026-01-08', 3, '{3,7}') = '2026-01-12'::timestamptz, 'one last check';
  assert public.next_follow_up_due('2026-01-01', '2026-01-12', 4, '{3,7}') is null, 'then nothing';
  assert public.next_follow_up_due('2026-01-01', '2026-01-01', 1, '{}') is null, 'no schedule, no reminders';
end $$;

-- ---------------------------------------------------------------------
-- SDR 1 logs a LinkedIn message
-- ---------------------------------------------------------------------
set request.jwt.claim.sub to '00000000-0000-0000-0000-000000000001';
set role authenticated;

do $$
declare
  r jsonb;
  l public.leads%rowtype;
  t public.tasks%rowtype;
begin
  r := public.record_outreach('50000000-0000-4000-8000-000000000001', 'linkedin', 'message',
                              'Hi Dana, saw your post about solar leads…', null,
                              '41000000-0000-4000-8000-000000000001');
  assert (r ->> 'step')::int = 1, 'first message is step 1';
  select * into l from public.leads where id = '50000000-0000-4000-8000-000000000001';
  assert l.status = 'contacted', 'lead moves to contacted';
  assert l.owner_id = '00000000-0000-0000-0000-000000000001', 'rep owns the lead';
  assert l.first_touch_at is not null and l.outreach_count = 1 and l.last_outreach_platform = 'linkedin', 'counters';
  assert l.next_follow_up_at between now() + interval '3 days' - interval '1 minute' and now() + interval '3 days' + interval '1 minute',
    'follow-up due in 3 days';
  select * into t from public.tasks where lead_id = l.id and status = 'open';
  assert t.kind = 'follow_up' and t.reason = 'no_reply' and t.assignee_id = l.owner_id, 'follow-up task for the owner';
  assert t.title = 'Follow up with Dana Reyes on LinkedIn', 'task title: ' || t.title;
  assert (select recipient_name from public.outreach_messages where id = (r ->> 'message_id')::uuid) = 'Dana Reyes',
    'recipient taken from the contact';
  assert exists (select 1 from public.lead_events where lead_id = l.id and type = 'outreach_sent'
                 and actor_id = '00000000-0000-0000-0000-000000000001'), 'logged in the activity timeline';

  -- Follow-up 1 (sent today): the first reminder is done, the next one is on day 7 at the earliest
  r := public.record_outreach('50000000-0000-4000-8000-000000000001', 'email', 'message', 'Following up…');
  assert (r ->> 'step')::int = 2, 'second message is step 2';
  assert (select count(*) from public.tasks where lead_id = l.id and status = 'done') = 1, 'previous reminder done';
  assert (select count(*) from public.tasks where lead_id = l.id and status = 'open') = 1, 'one open reminder';
  assert (select next_follow_up_at from public.leads where id = l.id) > now() + interval '6 days', 'next reminder on day 7';

  -- A back-dated message logged afterwards keeps its real first-touch date
  r := public.record_outreach('50000000-0000-4000-8000-000000000002', 'whatsapp', 'message', 'Hello!', null, null,
                              'Omar', 'Owner', now() - interval '5 days', true);
  select * into l from public.leads where id = '50000000-0000-4000-8000-000000000002';
  assert l.first_touch_at < now() - interval '4 days', 'first touch is the sent date';
  assert l.next_follow_up_at <= now() + interval '1 minute', 'overdue follow-up is due now';

  -- Future dates are refused
  begin
    perform public.record_outreach('50000000-0000-4000-8000-000000000002', 'email', 'message', 'x', null, null, null, null,
                                   now() + interval '2 days');
    raise exception 'future date accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Someone else's lead
  begin
    perform public.record_outreach('50000000-0000-4000-8000-000000000003', 'email');
    raise exception 'logged outreach on another rep''s lead';
  exception when insufficient_privilege then
    assert sqlerrm like 'MADVERT_NOT_OWNER%', sqlerrm;
  end;

  -- The SDR cannot write the log directly (only through record_outreach)
  begin
    insert into public.outreach_messages (lead_id, platform, sent_by)
    values ('50000000-0000-4000-8000-000000000001', 'email', '00000000-0000-0000-0000-000000000001');
    raise exception 'direct insert allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------
-- They answer: positive → reminders stop, lead moves to Replied
-- ---------------------------------------------------------------------
do $$
declare
  r jsonb;
  l public.leads%rowtype;
begin
  r := public.record_response('50000000-0000-4000-8000-000000000001', 'positive', 'email', 'Wants pricing', 2);
  select * into l from public.leads where id = '50000000-0000-4000-8000-000000000001';
  assert l.status = 'replied' and l.outcome = 'positive' and l.outcome_platform = 'email', 'positive reply recorded';
  assert (select count(*) from public.tasks where lead_id = l.id and status = 'skipped') = 1, 'waiting reminder skipped';
  assert (select title from public.tasks where lead_id = l.id and status = 'open') = 'Next step with Dana Reyes', 'next-step reminder';
  assert (select count(*) from public.lead_events where lead_id = l.id and type = 'response_logged') = 1, 'response logged';

  -- A meeting moves it forward; "later" after a meeting does not move it back
  perform public.record_response(l.id, 'meeting');
  assert (select status from public.leads where id = l.id) = 'meeting_booked', 'meeting booked';
  perform public.record_response(l.id, 'later', null, null, 30);
  assert (select status from public.leads where id = l.id) = 'meeting_booked', 'good news never moves a lead back';
  assert (select next_follow_up_at from public.leads where id = l.id) > now() + interval '29 days', 'check back in 30 days';

  -- Pipeline: lost closes every reminder
  r := public.move_lead(l.id, 'lost');
  assert (select status from public.leads where id = l.id) = 'lost', 'moved to lost';
  assert (select count(*) from public.tasks where lead_id = l.id and status = 'open') = 0, 'no reminders left';
  assert (select next_follow_up_at from public.leads where id = l.id) is null, 'no follow-up date';
end $$;

-- ---------------------------------------------------------------------
-- Outside outreach: a founder pitched directly on LinkedIn
-- ---------------------------------------------------------------------
do $$
declare
  r jsonb;
  r2 jsonb;
  l public.leads%rowtype;
begin
  r := public.add_outside_outreach(jsonb_build_object(
    'person_name', 'Layla Haddad', 'person_role', 'Founder', 'is_decision_maker', true,
    'company_name', 'Haddad Realty', 'company_domain', 'haddad-realty.test', 'country', 'ae',
    'linkedin_url', 'https://www.linkedin.com/in/layla-haddad-test/', 'platform', 'linkedin',
    'action', 'connection_request', 'message', 'Hi Layla — loved your post on off-plan leads.',
    'sent_at', (now() - interval '1 day')::text, 'lead_score', 55, 'score_tier', 'warm', 'channels', '["linkedin"]'::jsonb));
  assert (r ->> 'created_lead')::boolean, 'creates a lead';
  select * into l from public.leads where id = (r ->> 'lead_id')::uuid;
  assert l.source_kind = 'outreach' and l.status = 'contacted' and l.country = 'AE', 'outreach lead, contacted';
  assert l.owner_id = '00000000-0000-0000-0000-000000000001', 'owned by the rep who pitched';
  assert (select linkedin_confidence from public.contacts where id = (r ->> 'contact_id')::uuid) = 'exact', 'exact profile link';
  assert (select logged_outside from public.outreach_messages where lead_id = l.id) = true, 'marked as sent outside the portal';
  assert (select action from public.outreach_messages where lead_id = l.id) = 'connection_request', 'connection request';

  -- Same company again (another person): joins the existing lead, no duplicate company
  r2 := public.add_outside_outreach(jsonb_build_object(
    'person_name', 'Karim Haddad', 'person_role', 'Sales Director',
    'company_name', 'Haddad Realty LLC', 'company_domain', 'haddad-realty.test', 'platform', 'email', 'message', 'Hello'));
  assert not (r2 ->> 'created_lead')::boolean, 'reuses the company''s lead';
  assert (r2 ->> 'lead_id') = (r ->> 'lead_id'), 'same lead';
  assert (select count(*) from public.companies where domain = 'haddad-realty.test') = 1, 'one company';
  assert (select count(*) from public.contacts where company_id = (r ->> 'company_id')::uuid) = 2, 'two people';
  assert (r2 ->> 'step')::int = 2, 'second message on the lead';

  -- Opt-out: Do-Not-Contact list + hidden
  perform public.record_response(l.id, 'do_not_continue', 'email', 'Asked us to stop', null, true);
  assert exists (select 1 from public.dnc_list where kind = 'domain' and value = 'haddad-realty.test'), 'domain on DNC list';
  begin
    perform public.add_outside_outreach(jsonb_build_object(
      'person_name', 'Someone Else', 'company_name', 'Haddad Realty', 'company_domain', 'haddad-realty.test'));
    raise exception 'DNC company accepted';
  exception when insufficient_privilege then
    assert sqlerrm like 'MADVERT_DNC%', sqlerrm;
  end;
end $$;
reset role;

do $$
begin
  assert (select bool_and(is_dnc) from public.leads where company_name like 'Haddad Realty%'), 'opted-out leads hidden';
end $$;

-- ---------------------------------------------------------------------
-- SDR 2 cannot work SDR 1's lead; templates belong to their author
-- ---------------------------------------------------------------------
set request.jwt.claim.sub to '00000000-0000-0000-0000-000000000002';
set role authenticated;
do $$
declare
  n integer;
  tid uuid;
begin
  begin
    perform public.record_response('50000000-0000-4000-8000-000000000002', 'positive');
    raise exception 'SDR 2 recorded a response on SDR 1''s lead';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.move_lead('50000000-0000-4000-8000-000000000002', 'won');
    raise exception 'SDR 2 moved SDR 1''s lead';
  exception when insufficient_privilege then null;
  end;

  insert into public.outreach_templates (name, platform, body, created_by)
  values ('Solar opener', 'linkedin', 'Hi {first_name}…', '00000000-0000-0000-0000-000000000002')
  returning id into tid;
  begin
    insert into public.outreach_templates (name, platform, body, created_by)
    values ('Spoofed', 'email', 'x', '00000000-0000-0000-0000-000000000001');
    raise exception 'template created for someone else';
  exception when insufficient_privilege then null;
  end;
  perform set_config('test.template_id', tid::text, false);
end $$;
reset role;

set request.jwt.claim.sub to '00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$
declare
  n integer;
begin
  update public.outreach_templates set body = 'changed' where name = 'Solar opener';
  get diagnostics n = row_count;
  assert n = 0, 'SDR 1 cannot edit SDR 2''s template';
  assert (select count(*) from public.outreach_templates) = 1, 'but can read it';
end $$;
reset role;

-- Managers can work any lead
set request.jwt.claim.sub to '00000000-0000-0000-0000-00000000000b';
set role authenticated;
do $$
begin
  perform public.record_response('50000000-0000-4000-8000-000000000002', 'not_interested');
  assert (select status from public.leads where id = '50000000-0000-4000-8000-000000000002') = 'lost', 'manager recorded it';
  assert (select count(*) from public.tasks where lead_id = '50000000-0000-4000-8000-000000000002' and status = 'open') = 0,
    'not interested stops reminders';
end $$;
reset role;

\echo 'All outreach database tests passed ✔'
