-- Database tests for the Phase 2 pipeline: source claiming, the signal work queue,
-- fuzzy dedupe, the cron token, scheduler guards, summaries and retention.
-- Runs after rls.test.sql (reuses its team members). Never touches Supabase.
\set ON_ERROR_STOP 1

-- Start from a quiet queue.
update public.raw_signals set status = 'accepted';
update public.sources set is_enabled = false, last_run_at = null, last_status = 'never';

-- ---------------------------------------------------------------------
-- claim_due_sources
-- ---------------------------------------------------------------------
do $$
declare
  n integer;
  rss_id uuid := (select id from public.sources where kind = 'rss');
  reddit_id uuid := (select id from public.sources where kind = 'reddit');
begin
  select count(*) into n from public.claim_due_sources();
  assert n = 0, 'nothing is due while every connector is off (manual never runs on a schedule)';

  update public.sources set is_enabled = true where kind in ('rss', 'google_alerts', 'manual');
  select count(*) into n from public.claim_due_sources();
  assert n = 2, 'enabled rss + google_alerts are claimed, manual is not: got ' || n;
  assert (select last_status from public.sources where id = rss_id) = 'running', 'claimed source is marked running';

  select count(*) into n from public.claim_due_sources();
  assert n = 0, 'a running source is not claimed twice';

  update public.sources set last_status = 'ok', last_run_at = now() - interval '20 minutes' where id = rss_id;
  select count(*) into n from public.claim_due_sources(null, 10);
  assert n = 0, 'rss (every 30 min) is not due after 20 minutes';

  update public.sources set last_run_at = now() - interval '29 minutes 30 seconds' where id = rss_id;
  select count(*) into n from public.claim_due_sources();
  assert n = 1, 'one minute of slack: due at 29m30s';

  update public.sources set last_status = 'running', last_run_at = now() - interval '9 minutes'
   where kind = 'google_alerts';
  update public.sources set run_every_minutes = 5 where kind = 'google_alerts';
  select count(*) into n from public.claim_due_sources();
  assert n = 0, 'a run that started 9 minutes ago is still running';
  update public.sources set last_run_at = now() - interval '16 minutes' where kind = 'google_alerts';
  select count(*) into n from public.claim_due_sources();
  assert n = 1, 'a run stuck for 10+ minutes can be claimed again';
  update public.sources set run_every_minutes = 15 where kind = 'google_alerts';

  select count(*) into n from public.claim_due_sources(reddit_id);
  assert n = 1, 'Run now claims a specific connector even when it is switched off';
end $$;

-- ---------------------------------------------------------------------
-- claim_raw_signals
-- ---------------------------------------------------------------------
insert into public.raw_signals (id, source_kind, url, url_hash, title, fetched_at) values
  ('10000000-0000-4000-8000-000000000001', 'rss', 'https://q.test/1', 'q1', 'one', now() - interval '3 minutes'),
  ('10000000-0000-4000-8000-000000000002', 'rss', 'https://q.test/2', 'q2', 'two', now() - interval '2 minutes'),
  ('10000000-0000-4000-8000-000000000003', 'rss', 'https://q.test/3', 'q3', 'three', now() - interval '1 minute');

do $$
declare
  n integer;
  first_id uuid;
begin
  select id into first_id from public.claim_raw_signals(1) limit 1;
  assert first_id = '10000000-0000-4000-8000-000000000001', 'oldest signal is claimed first';
  assert (select status from public.raw_signals where id = first_id) = 'processing', 'claimed → processing';
  assert (select attempts from public.raw_signals where id = first_id) = 1, 'attempt counted';
  assert (select locked_until from public.raw_signals where id = first_id) > now(), 'lease set';

  select count(*) into n from public.claim_raw_signals(10);
  assert n = 2, 'the other two are claimed: got ' || n;
  select count(*) into n from public.claim_raw_signals(10);
  assert n = 0, 'leased signals are not handed out twice';

  -- A failed signal is retried once its back-off has passed…
  update public.raw_signals set status = 'error', locked_until = now() - interval '1 second'
   where id = '10000000-0000-4000-8000-000000000002';
  select count(*) into n from public.claim_raw_signals(10, 120, array['10000000-0000-4000-8000-000000000002'::uuid]);
  assert n = 1, 'error signal retried after back-off';

  -- …but not after five attempts.
  update public.raw_signals set status = 'error', locked_until = null, attempts = 5
   where id = '10000000-0000-4000-8000-000000000003';
  select count(*) into n from public.claim_raw_signals(10);
  assert n = 0, 'five failed attempts → left for a human';
end $$;

-- ---------------------------------------------------------------------
-- find_similar_signal (exact text hash and SimHash Hamming distance)
-- ---------------------------------------------------------------------
insert into public.raw_signals (id, source_kind, url, url_hash, content_hash, simhash, created_at, status) values
  ('20000000-0000-4000-8000-00000000000a', 'rss', 'https://d.test/a', 'da', 'hash-a', 1234567890123456789, now() - interval '3 hours', 'accepted'),
  ('20000000-0000-4000-8000-00000000000b', 'rss', 'https://d.test/b', 'db', 'hash-b', 1234567890123456789 # 5, now() - interval '2 hours', 'pending'),
  ('20000000-0000-4000-8000-00000000000c', 'rss', 'https://d.test/c', 'dc', 'hash-c', 1234567890123456789 # 1023, now() - interval '1 hour', 'pending'),
  ('20000000-0000-4000-8000-00000000000d', 'reddit', 'https://d.test/d', 'dd', 'hash-a', null, now(), 'pending'),
  ('20000000-0000-4000-8000-00000000000e', 'rss', 'https://d.test/e', 'de', 'hash-e', -1234567890123456789, now(), 'pending');

do $$
begin
  assert public.find_similar_signal('20000000-0000-4000-8000-00000000000b') = '20000000-0000-4000-8000-00000000000a',
    '2 bits apart → near-duplicate of the earlier signal';
  assert public.find_similar_signal('20000000-0000-4000-8000-00000000000c') is null, '10 bits apart → different post';
  assert public.find_similar_signal('20000000-0000-4000-8000-00000000000d') = '20000000-0000-4000-8000-00000000000a',
    'same normalised text → duplicate even without a SimHash';
  assert public.find_similar_signal('20000000-0000-4000-8000-00000000000a') is null, 'the original is never its own duplicate';
  assert public.find_similar_signal('20000000-0000-4000-8000-00000000000e') is null, 'negative (signed) SimHash values work';
  assert public.find_similar_signal('20000000-0000-4000-8000-00000000000c', 21, 10) = '20000000-0000-4000-8000-00000000000a',
    'distance threshold is configurable';
end $$;

-- ---------------------------------------------------------------------
-- verify_cron_token
-- ---------------------------------------------------------------------
do $$
begin
  assert not public.verify_cron_token(repeat('a', 64)), 'no token stored yet → false';
  perform vault.create_secret(repeat('b', 64), 'leadportal_cron_token', 'test');
  assert public.verify_cron_token(repeat('b', 64)), 'matching token → true';
  assert not public.verify_cron_token(repeat('c', 64)), 'wrong token → false';
  assert not public.verify_cron_token('b'), 'short token → false';
  assert not public.verify_cron_token(null), 'null token → false';
end $$;

-- ---------------------------------------------------------------------
-- Scheduler guards (pg_cron is not installed on the test database)
-- ---------------------------------------------------------------------
do $$
begin
  begin
    perform public.schedule_collectors('https://leads.madvert.test', 10);
    raise exception 'should need pg_cron';
  exception when others then
    assert sqlerrm like 'MADVERT_SCHEDULER_UNAVAILABLE%', 'unexpected: ' || sqlerrm;
  end;
  begin
    perform public.schedule_collectors('http://insecure.test', 10);
    raise exception 'should reject http';
  exception when others then
    assert sqlstate = '22023', 'http URL rejected, got ' || sqlerrm;
  end;
  begin
    perform public.schedule_collectors('https://leads.madvert.test', 2);
    raise exception 'should reject 2 minutes';
  exception when others then
    assert sqlstate = '22023', 'too-frequent schedule rejected, got ' || sqlerrm;
  end;
  assert (public.unschedule_collectors() ->> 'enabled') = 'false', 'unschedule is a no-op without pg_cron';
  assert (public.collector_schedule_status() ->> 'pg_cron') = 'false', 'status reports pg_cron missing';
end $$;

-- An SDR cannot touch the schedule or the worker functions.
set request.jwt.claim.sub to '00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$
begin
  begin
    perform public.schedule_collectors('https://leads.madvert.test', 10);
    raise exception 'sdr should not schedule';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.collector_schedule_status();
    raise exception 'sdr should not read scheduler status';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.claim_raw_signals(1);
    raise exception 'authenticated users cannot claim queue items';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.verify_cron_token(repeat('b', 64));
    raise exception 'authenticated users cannot test cron tokens';
  exception when insufficient_privilege then null;
  end;
  assert (select cost_usd from public.ai_spend_summary()) = 0, 'SDRs see no AI spend (RLS)';
  assert (select sum(total) from public.signal_stats()) > 0, 'team members see queue stats';
end $$;
reset role;

-- A manager sees the scheduler status and AI spend; only admins schedule.
insert into public.ai_usage (model, purpose, input_tokens, output_tokens, cost_usd) values
  ('claude-haiku-5-5', 'classify', 1000, 200, 0.0002),
  ('claude-haiku-5-5', 'classify', 1000, 200, 0.0002),
  ('claude-haiku-5-5', 'classify', 1000, 200, 0.0002);
insert into public.ai_usage (created_at, model, purpose, cost_usd)
  values (date_trunc('month', now()) - interval '1 day', 'claude-haiku-5-5', 'classify', 5);

set request.jwt.claim.sub to '00000000-0000-0000-0000-00000000000b';
set role authenticated;
do $$
begin
  assert (public.collector_schedule_status() ->> 'pg_net') = 'false', 'manager reads scheduler status';
  assert (select calls from public.ai_spend_summary()) = 3, 'this month only';
  assert (select cost_usd from public.ai_spend_summary()) = 0.0006, 'month-to-date spend';
  begin
    perform public.schedule_collectors('https://leads.madvert.test', 10);
    raise exception 'manager should not schedule';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------
insert into public.raw_signals (id, source_kind, url, url_hash, status, created_at) values
  ('30000000-0000-4000-8000-000000000001', 'rss', 'https://r.test/1', 'r1', 'rejected', now() - interval '40 days'),
  ('30000000-0000-4000-8000-000000000002', 'rss', 'https://r.test/2', 'r2', 'rejected', now() - interval '5 days'),
  ('30000000-0000-4000-8000-000000000003', 'rss', 'https://r.test/3', 'r3', 'accepted', now() - interval '40 days'),
  ('30000000-0000-4000-8000-000000000004', 'rss', 'https://r.test/4', 'r4', 'duplicate', now() - interval '40 days');

do $$
declare
  result jsonb := public.purge_stale_signals(30);
begin
  assert (result ->> 'signals')::int = 2, 'old rejected + duplicate signals purged: ' || result;
  assert exists (select 1 from public.raw_signals where id = '30000000-0000-4000-8000-000000000002'), 'recent rejects kept';
  assert exists (select 1 from public.raw_signals where id = '30000000-0000-4000-8000-000000000003'), 'accepted kept';
end $$;

\echo 'All pipeline database tests passed ✔'
