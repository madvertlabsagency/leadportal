# Architecture

How the Madvert Labs Intent Lead Portal works, and why it is built this way.

## Data flow

```mermaid
flowchart LR
  subgraph Sources["Public sources (official APIs / feeds)"]
    R[Reddit API]:::src
    G[Google Alerts RSS]:::src
    F[Generic RSS]:::src
    J[Greenhouse / Lever / Ashby job boards]:::src
    H[HN Algolia]:::src
    M[Manual capture / bookmarklet]:::src
  end
  Sources -->|"fetch() → RawSignal[]"| RS[(raw_signals queue)]
  RS --> D{Dedupe<br/>url hash · content hash · simhash}
  D -->|duplicate| X[linked to original]
  D --> P[Keyword pre-filter<br/>ICP intent / negative keywords]
  P --> C[AI classify<br/>Haiku → strict JSON, zod-validated]
  C -->|not intent| Drop[stored, not shown]
  C --> E[Enrich<br/>public business info only]
  E --> S[Score<br/>intent × freshness × ICP fit × contactability]
  S --> L[(leads)]
  L -->|Supabase Realtime| UI[Live Feed in every open browser]
  classDef src fill:#eef6ff,stroke:#0f6bff;
```

Phase 1 shipped everything from `leads` rightwards: the schema, security, the feed UI
and realtime delivery. Phase 2 adds the left side: connectors, dedupe, the keyword
screen and AI classification, scheduled by Supabase. Phase 3 adds enrichment (below),
which runs after classification in the same scheduler tick and re-scores the lead.
Phase 5 adds analytics, exports, the Google Sheets mirror and notifications (below);
the Sheets sync and notifications also run in the scheduler tick.
Phase 6 adds Settings and the Compliance center (below). They change rows the pipeline
already reads (`icps`, `settings`, `dnc_list`), so no new tables were needed.
Job boards and HN are planned. Reddit needs approval.

## Database

All SQL is in `supabase/migrations/`. `supabase/setup.sql` is generated from it for
one-paste setup.

| Table | Purpose |
| --- | --- |
| `icps` | Editable ideal customer profiles: geography, industry / intent / negative keywords, active toggle |
| `sources` | One row per connector: on/off, config, schedule, last run, items found, last error |
| `source_runs` | History of every connector run (Source Health) |
| `raw_signals` | Queue of everything collected, with dedupe hashes, processing status, attempts and a lease lock |
| `companies` | Businesses: domain (unique), public contact info, socials. Trigram index for fuzzy matching. |
| `contacts` | People at those businesses. Email has a status: `public`, `guessed`, `mx_valid` or `unknown`. |
| `leads` | One business with intent: scores, evidence quote, AI reasoning, pipeline status, owner and lock. Full-text search column. |
| `lead_events` | Append-only activity log |
| `tasks`, `outreach_drafts` | Follow-ups and AI drafts (Phase 4) |
| `team_members`, `team_invites` | Team and roles: `sdr`, `manager`, `admin` |
| `dnc_list` | Do-not-contact emails, domains and phones |
| `settings` | Key/value JSON: scoring weights, AI models and budget, limits, notifications, brand voice |
| `ai_usage` | Every AI call with tokens and cost. The `ai_usage_monthly` view feeds the budget meter. |

### Security model (Row Level Security)

RLS is on for every table, and the `anon` role has no access at all. Policies use
small `SECURITY DEFINER` helpers (`is_team_member()`, `is_manager()`, `is_admin()`)
wrapped in `(select …)` so Postgres evaluates them once per query.

- **Invite-only sign-up.** A trigger on `auth.users` rejects any email that is not in
  `team_invites` (`MADVERT_NOT_INVITED`). Invited users get their role and name from
  the invite automatically.
- **Sign-in.** Email + password is the default; an emailed magic link is the
  alternative. Admins add people from the Team page. A server action checks the
  caller is an admin, writes the invite through RLS, then creates the account with
  the secret key (`auth.admin.createUser`, pre-confirmed), so no email delivery is
  needed. Deactivating someone sets `is_active = false`, which removes all data access
  through RLS at once, and also bans the auth user so no new session can start.
- **Leads.** Every active member can read leads. Leads on the do-not-contact list are
  visible to managers only. An SDR can update a lead only if it is unowned or theirs,
  and cannot hand it to someone else. Managers can reassign and override locks.
- **Locks and auto-ownership.** `guard_lead_update()` enforces locks. When an SDR moves
  an unowned lead forward, they become its owner, and `first_touch_at` and
  `last_activity_at` are kept up to date.
- **Activity log.** `log_lead_changes()` writes creation, status, assignment and lock
  events. Nobody can edit or delete `lead_events`.
- **Settings.** Only admins change settings, roles and invites. Members cannot promote
  themselves: `guard_team_member_update()` stops that.
- **Server-only writes.** Collectors and the pipeline use the secret key on the server.
  The browser only ever has the publishable key, so RLS applies to it.

`supabase/tests/rls.test.sql` proves each of these rules against a real Postgres.
CI runs it (`npm run test:db`).

### Realtime

`leads`, `lead_events`, `tasks` and `sources` are in the `supabase_realtime`
publication. The feed subscribes to `postgres_changes` on `leads`, which RLS filters
per user. On each insert or update it fetches the joined row (ICP, company, contact).
A new lead slides in at the top, or waits behind a "N new leads" button if the user
has scrolled down.

## Scoring

```
Lead Score (0–100) = intent × freshness × ICP fit × contactability
```

| Factor | Default (editable in `settings.scoring`) |
| --- | --- |
| Intent | AI intent score, 0–100 |
| Freshness | Halves every 72 h, never below 0.35. Unknown post date counts as 0.75. |
| ICP fit | 1.0 for a country in the ICP, 0.85 if unknown, 0.4 if outside |
| Contactability | 0.55 + 0.10 per reachable channel (email, phone, WhatsApp, LinkedIn profile, website), maximum 1.0. A LinkedIn *search* link and an unverified guessed email (`email_status = guessed`) do not count; an MX-checked guess does. |
| Tiers | Hot ≥ 75, Warm ≥ 50, otherwise Cold |

Each lead stores its `score_breakdown`, so the portal can show *why* a lead scored as
it did. Leads are scored when saved (from what the post itself gives) and re-scored by
`src/lib/enrich/rescore.ts` once their company is enriched (`score_breakdown.enriched`),
and immediately when a new lead joins an already-enriched company.

## Scheduling collectors

**Decision: Supabase `pg_cron` + `pg_net` call a protected Next.js endpoint,
`/api/cron/tick`. The `raw_signals` table is the work queue.**

```
pg_cron (every N min) ──net.http_post──► /api/cron/tick ──► runTick()
                                            │  0. ensureStarterData()   built-in sources; starter ICPs if none exist
                                            │  1. collectDueSources()  ≤ 60 % of the 50 s budget
                                            │  2. processSignals()      rounds of 10 until the budget ends
                                            │  3. purge_stale_signals() once a day
                                            └► settings.scheduler_heartbeat (shown on Source health)
```

- **Starter data.** `src/lib/setup/starter.ts` keeps built-in sources (AI web search) present
  and, when the `icps` table is completely empty, inserts the six playbook ICPs, every
  connector and the default settings (`ignoreDuplicates`, so existing rows are never
  changed). It runs at the start of every tick and when the feed or Source health finds no
  ICPs, so a database whose seed never ran still works. `supabase/seed.sql` holds the same
  ICPs; `starter-data.test.ts` keeps the two in step.
- **Auth.** An admin presses **Turn on** in Source health. That calls
  `schedule_collectors(app_url, minutes)`, which creates a random 64-character token in
  **Supabase Vault** and schedules the job with the token in its `Authorization`
  header. The endpoint checks the token with `verify_cron_token()`, which only the
  service role may call. No secret is ever copied by hand. A `CRON_SECRET` env var is
  accepted too, for other schedulers.
- **No double work.** `claim_due_sources()` and `claim_raw_signals()` use
  `FOR UPDATE SKIP LOCKED` and set a lease (`locked_until`). Overlapping ticks never
  take the same row. A crashed run's rows go back in the queue when the lease
  expires. A signal is tried at most 5 times, with exponential back-off between AI
  outages.
- **Failures are visible.** Every run writes a `source_runs` row with counts and a log
  of up to 60 lines. The source row keeps `last_status`, `last_error` and
  `consecutive_failures`. After 12 failures in a row a source switches itself off.
- **Housekeeping.** Rejected and duplicate signals with no lead are deleted after 30
  days, and run logs after 60 days. That keeps the free 500 MB database small.

Why this rather than a GitHub Actions cron:

| | Supabase pg_cron → API route | GitHub Actions cron |
| --- | --- | --- |
| Timing | Runs on the minute, inside the database | Best effort. Runs are often delayed and sometimes dropped at busy times. |
| Stays on | Yes | GitHub disables scheduled workflows in public repos after 60 days without commits |
| Free minutes | Not metered | Unlimited for public repos. Private repos get 2,000 min/month, and runs every 15 min (~2,900 min/month) go over. |
| Code | One TypeScript codebase, the same as the portal | Same, but needs a full checkout and `npm ci` per run (~1 min overhead) |
| Retries | Queue rows carry `attempts` and `locked_until`, so a failed batch is picked up by the next tick | Whole run fails |

Supabase Edge Functions were the third option. They would split the code into a
second runtime (Deno) with its own dependencies and tests, for no reliability gain
over calling the app's own endpoint.

Caveats:

- **Free Supabase projects pause after 7 days of inactivity.** The collectors keep
  the project active once they run.
- **Vercel Hobby is non-commercial.** The cron endpoint works on any host. Use Vercel
  Pro, or another host that allows commercial use on its free tier.
- **The repository is public.** The workflow and the ICP keywords in `seed.sql` are
  visible to anyone. Making the repository private is recommended. Nothing secret is
  committed either way.

## Processing pipeline

`src/lib/pipeline/process.ts`. Each step writes its result onto the signal, so
nothing is dropped silently:

1. **Dedupe** (`find_similar_signal`). The exact URL is already unique via
   `url_hash`, the sha256 of the canonical URL (tracking parameters stripped, Google
   redirects unwrapped, Reddit mirror hosts merged). The function also catches the
   same text (`content_hash`) and near-copies: a 64-bit **SimHash** over word unigrams
   and bigrams within Hamming distance 6, from the last 21 days. That threshold was
   measured on reposts, edits and crossposts (3–6 bits) against different posts on
   the same topic (17+ bits).
2. **Keyword screen** (`prefilter.ts`, free). Needs an ICP industry match plus a
   buying or hiring phrase, and no seller or job-seeker phrases. Manual captures skip
   this step and go straight to the AI.
3. **Classify.** Claude (`classify-ai.ts`) returns strict JSON via structured outputs,
   validated again with zod (`classification-parse.ts`). Unknown ICPs, non-buyers,
   free-mail addresses and quotes or contacts not found verbatim in the post are
   removed. The post is passed as untrusted data, so instructions inside it are
   ignored. Without a key, over budget, or when Claude fails, the keyword rules
   classify instead (`classify-rules.ts`).
4. **Decide** (`decide.ts`). Rejects non-relevant posts and intent below
   `min_intent_score` (default 55), with a human-readable reason. "Save as lead
   anyway" (`force`) skips this check.
5. **Store.** Find or create the company (by domain, otherwise by normalised name). Add
   a contact only if a name or a public business email or phone exists. Check the
   do-not-contact list. Insert the scored lead. Realtime then shows it everywhere.

## Enrichment (Phase 3)

`src/lib/enrich/`. Free, public, business-only. No new table: queue state lives on the
company row.

| Step | Where | Rule |
| --- | --- | --- |
| Queue | `run.ts` `enrichPending` | Companies with a non-DNC lead and `enriched_at is null`, newest first. Claimed with an optimistic update on `updated_at`; lock, attempts and back-off live in `companies.enrichment._job`. After 3 failed attempts the company is closed as `failed`. Runs in each tick after classification, using the time left. |
| Website | `website.ts`, `enrich-company.ts` | Known site → the lead's own page if its domain is the company name → guessed domains (`candidateDomains`: name words minus legal suffixes × the country's TLDs, DNS-checked first) → one Claude web search (`search.ts`, optional, capped per day). A homepage is accepted only if its title, `og:site_name` or schema.org name contains the company name (`siteMatchesCompany`; for a search result, the page text is enough), and never if it looks parked. |
| Pages | `enrich-company.ts` | Homepage + up to 4 contact/team/about pages from its own links (`pickFollowUpPages`), or the usual paths if the menu is built by JavaScript. Every request goes through `PoliteHttp` (robots.txt, 1 req/s/host, UA, redirect checks). Forbidden and search-only hosts are refused there. |
| Details | `extract.ts`, `html.ts` | `mailto:` and visible addresses (`[at]`/`[dot]` unwrapped), ranked role addresses on the company's own domain first; web designers' and platform addresses dropped. `tel:`, international and labelled numbers, normalised to E.164 with the company's country. `wa.me`/`api.whatsapp.com` links. Social profile links (company LinkedIn, X, Instagram, Facebook), stored as links and never fetched. schema.org Organization/LocalBusiness (name, email, telephone, address, sameAs, founder). `<address>` blocks. |
| Decision makers | `people.ts`, `extract.ts`, `ai-people.ts`, `search.ts` | Roles ranked: founder/owner → CEO/MD/GM/president → marketing head → sales/ops head → director/partner; assistants and juniors excluded. Sources: schema.org Person/founder, team cards ("name" next to "role" lines), "founded by", Claude Haiku reading the team/about text (names must appear verbatim on the page), or public press via web search (names must appear in the text the search tool cited). At most 3 per company. |
| LinkedIn | `people.ts` | `exact` only when the company's own page links `/in/` for that person (link text or slug matches the name, or the link sits on their team card and the slug contains part of their name). Otherwise a people-search URL with `linkedin_confidence = search`. |
| Email | `people.ts`, `dns.ts` | Published addresses are `public`. Otherwise one guess per decision maker using the pattern learnt from the company's own published addresses (else `first@`), Latin-script names only: `mx_valid` when the domain has an MX record, `guessed` when DNS can't tell, none when the domain takes no mail. No SMTP probing. |
| Save | `run.ts` `saveEnrichment` | Fills only empty company fields, recording `{source, url, at}` per field in `companies.enrichment`. Merges into an existing company that already owns the found domain. Adds decision makers to `contacts` (or completes a matching existing contact) with `data_source` and `source_url`. Re-checks the DNC list. Re-scores every lead of the company and gives contact-less leads the best decision maker. Realtime UPDATE refreshes the cards. |

Settings live in the `enrichment` settings row (`settings.ts`): `enabled`,
`guess_emails`, `ai_people`, `web_search`, `max_searches_per_day` (default 10),
`max_pages_per_site` (default 5). AI usage is recorded in `ai_usage` with purpose
`enrich` and counts toward the monthly budget; web search is skipped when less than
$0.05 of budget is left.

## AI

| Use | Model (configurable) | Estimate |
| --- | --- | --- |
| Classify and extract a signal | `claude-haiku-5-5` | ~1,500 input + 300 output tokens ≈ **$0.0003 per signal**, so 10,000 signals a month is about **$3** |
| Read a company's team/about page for decision makers | `claude-haiku-5-5` | ~2,000 input + 100 output tokens ≈ **$0.0003 per company** |
| Find a website / owner by web search (only when the free steps fail) | `claude-haiku-5-5` + web search | 1–2 searches ≈ **$0.02 per company**, capped at 10 companies a day |
| Draft outreach (email, LinkedIn, WhatsApp) | `claude-sonnet-5-5` | ~3,000 input + 1,000 output tokens ≈ **$0.016 per lead**, so 500 leads a month is about **$8** |

- Model names live in `src/config/ai.ts` and the `ai` settings row, never in the code
  that calls them.
- The system prompt (ICP definitions and rules) is marked for prompt caching, so
  repeat calls read it at a tenth of the price.
- The free keyword screen drops obvious non-matches before any AI call.
- Every call is recorded in `ai_usage` with tokens and cost. When the monthly budget
  (`settings.ai.monthly_budget_usd`, default $25) is reached, the pipeline switches to
  **rules-only mode**, which uses keyword scoring only. Rules-only mode can also be
  turned on by hand (`rules_only_mode`).
- Malformed or refused output is never inserted: that post is classified by the
  keyword rules instead. Outages (429/5xx) leave the post in the queue for a later
  run.

## Connectors and compliance

Every connector lives in `src/connectors/` and implements the same interface
(`types.ts`):

```ts
interface Connector<Config> {
  kind: string;
  configSchema: z.ZodType<Config>;          // validated before every run and on save
  requiredEnv?: string[];                   // shown on Source health when missing
  scheduled: boolean;
  fetch(config: Config, ctx: { http: PoliteHttp; now: Date; log; env }): Promise<RawSignal[]>;
}
```

| Connector | How it reads |
| --- | --- |
| `ai-search.ts` | Claude with Anthropic's server-side `web_search` tool. Each run covers one ICP in one market, chosen by `src/lib/sources/ai-search-plan.ts`: a smooth weighted round-robin over ICP weights (playbook defaults 30/30/20/10/5/5, editable as `icp_weights` in the source config), and per ICP a second cycle over its markets (`market_weights`, default UAE & GCC 50 / USA 30 / UK 20). Scheduled runs advance one step per interval; "Run now" uses the minute. 1–5 searches per run, and blocks forbidden platforms and Reddit. A URL is kept only if it appears in the returned search results or citations. The body is the search's own `cited_text`, and Claude's quote is used (flagged `quote_verified: false`) only when there is none. Cost is recorded in `ai_usage` and the monthly budget is respected. The keyword screen is skipped for these results. |
| `ai-jobs.ts` | Same runner as `ai-search.ts` (`runAiSearch`) with a job-ad prompt and `allowed_domains` set to the market's job sites plus ATS careers hosts (the API takes allowed or blocked domains, never both). Indeed, Glassdoor, Bayt, Naukrigulf and the other boards are `SEARCH_ONLY_HOSTS` in `policy.ts`: `PoliteHttp` refuses them like forbidden hosts, so nothing in the portal (including later enrichment) fetches them; they are only found through the search provider. |
| `google-alerts.ts` | Google Alerts RSS delivery feeds; Google redirect links unwrapped |
| `rss.ts` | Any public RSS 2.0 / Atom / RDF feed (`fast-xml-parser`, DOCTYPE stripped, so no XXE) |
| `reddit.ts` | Official OAuth Data API (`client_credentials`), Reddit's required User-Agent format, stops when `x-ratelimit-remaining` runs low. Needs an approved app. |
| manual | `/capture` page and bookmarklet, so a person submits what they are reading |

Connectors that read pages never call `fetch` directly; AI web search makes no page
requests at all, because the search runs on Anthropic's servers. `PoliteHttp`
(`http.ts`) is the only way onto the network, and it:

- sends `User-Agent: MadvertLabsLeadPortal/1.0 (+https://<site>/bot)`; `/bot` is a
  public page explaining the bot and how to block it;
- refuses LinkedIn, Facebook, Instagram, Threads, Upwork and X outright
  (`policy.ts`), before any request, robots.txt included;
- follows redirects by hand, checking the host policy and robots.txt on **every
  hop**;
- reads robots.txt per RFC 9309: product-token or `*` group, longest match wins,
  Allow wins ties, 4xx means allowed, 5xx or unreachable means disallowed, up to 5
  redirects, and Crawl-delay is honoured;
- allows at most one request per second per host, retries 408/425/429/5xx with
  exponential back-off, jitter and Retry-After, caps responses at 3 MB, and enforces
  a timeout and the run's deadline.

Rules every connector must meet, checked against each source's current terms before
it is written:

- Only official APIs, public RSS/JSON feeds, or pages whose terms allow automated
  access.
- Never scrape LinkedIn, Upwork, Facebook or Instagram. No personal logins, no
  CAPTCHA or rate-limit bypassing. LinkedIn appears only as a link: a known public
  profile URL, otherwise a LinkedIn search URL, labelled as such.
- Store business contact information only. Emails must be publicly published. Pattern
  guesses are labelled `guessed`, and only the domain's MX record is checked.
- **Reddit** commercial use needs a separate agreement with Reddit. The connector
  ships off and only runs with approved credentials.
- **X (Twitter)** is disabled by default: its API needs a paid plan.

## Outreach, follow-ups and pipeline (Phase 4)

Migration `20261211000001_outreach.sql`. All writes that touch several rows go through
`SECURITY DEFINER` functions, so the rules hold no matter which screen calls them:

| Function | What it does |
| --- | --- |
| `record_outreach()` | Inserts an `outreach_messages` row (platform, action, step, recipient, message, AI score, `logged_outside`). Moves New/Researching to Contacted, sets the owner if empty, closes open follow-ups and schedules the next one. |
| `record_response()` | Sets `leads.outcome` and moves the stage with `statusAfterOutcome` (good news never moves a lead backwards). Skips open follow-ups and optionally creates a next-step task. An opt-out adds the company's domain to the DNC list. |
| `add_outside_outreach()` | Someone pitched outside the portal (for example a LinkedIn DM). Finds the company by domain or normalised name, or creates it plus a lead with `source_kind = 'outreach'`. Adds the person as a contact and records the message. These leads stay out of the Live Feed. |
| `move_lead()` | Pipeline moves. Leaving "waiting for a reply" closes the no-reply follow-ups; every move writes a `status_changed` event. |

**Follow-up rule** (`src/lib/outreach/follow-up.ts`, mirrored in SQL):

- Step 1 is due at first touch + 3 days.
- Step 2 is due at the later of first touch + 7 days and the time step 1 was sent + 4 days.
- After the last scheduled step comes one "last check" at sent + 4 days, then nothing.
- The days come from `settings.follow_up.days_after_first_touch`.
- `followUpDays` on a log overrides this: `null` uses the schedule, `0` sets no reminder, `N` sets N days.

**Data access.** Phase 4 reads and writes go through the `OutreachRepo` interface
(`src/lib/outreach/repo.ts`), which has two implementations:

- `SupabaseOutreachRepo`, as the signed-in user, so RLS applies.
- `DemoOutreachRepo`, an in-memory store with the same rules, used for demo mode and the e2e tests.

Loaders in `src/lib/outreach/load.ts` give each page a `renderedAt` timestamp, so client
components render the same relative times on the server and in the browser.

**AI** (`src/lib/outreach/ai.ts`):

- Drafts and message reviews use the drafting model from settings (Sonnet).
- Both use structured JSON output validated with zod, are recorded in `ai_usage`, and
  count toward the monthly budget.
- With no key, in rules-only mode, or once the budget is used up, they fall back to
  `drafts-rules.ts` and `review-rules.ts`.
- `review-rules.ts` also applies hard caps whatever the AI says:
  - over 300 characters for a LinkedIn connection note;
  - "monitoring"/"tracking you" language;
  - a missing opt-out line in a cold email.
- Prompts never ask for or infer protected traits.

**Assignment** (`src/lib/outreach/assignment.ts`): `settings.assignment.mode` is
`manual` or `round_robin`. Round-robin gives each new lead to the least-loaded active
SDR. It falls back to all active members, and can be narrowed per ICP with `by_icp`.
Lead locks (`locked_by`, `locked_until`) stop two reps from working the same lead.

## Analytics, exports, Sheets and notifications (Phase 5)

Phase 5 adds **no migration**. It reads the Phase 1–4 tables and keeps its own state
in `settings` rows (key/value JSON).

**Analytics** (`src/lib/analytics/`). `repo.analyticsRaw()` loads the leads found in
the period and the period before, their outreach messages and team members. All the
maths is a pure function, `computeAnalytics()`: KPIs, per-day series, funnel, reply
rate by channel and rep, score bands, time to first touch and source table. That keeps
it unit-testable and identical in demo and live mode. Days are bucketed in the team's
time zone. The funnel counts a lead as having reached a stage if it is there now or
went past it (any outcome implies contact), so it never goes up from one step to the
next. Charts are Recharts. Series colours are fixed per source, never by rank, and each
chart has a table view.

**Exports** (`src/lib/export/`, `GET /api/export/leads`).

- The route takes the same query string as the Leads page, plus `format` and optional
  `ids`. It runs as the signed-in user, so RLS applies, and do-not-contact leads are
  excluded.
- Limits: 5,000 rows for CSV/Excel and 500 for PDF.
- CSV is UTF-8 with a BOM.
- The `.xlsx` is built by hand (SpreadsheetML zipped with `fflate`): frozen header,
  filter, real date cells, and an About sheet with the filters.
- Text that starts with `= + - @` is prefixed so spreadsheets don't run it as a formula.
- The PDF uses `pdf-lib` with an embedded Inter subset and the logo. Both are bundled
  with the function through `outputFileTracingIncludes`.

**Google Sheets mirror** (`src/lib/sheets/`).

- It signs a service-account JWT (RS256 with `node:crypto`), exchanges it for a token,
  then makes three calls:
  1. Adds the tab if it's missing and formats the header.
  2. Writes every row with `valueInputOption=RAW`, so nothing is evaluated as a formula.
  3. Clears rows left over from a longer previous sync.
- It runs in the scheduler tick at most every 15 minutes, or on **Sync now**.
- Status is saved in `settings.sheets_sync` and shown on the Export button and Settings.

**Notifications** (`src/lib/notify/`).

- Channels come only from environment variables: Resend for email, a Slack incoming
  webhook, and the Telegram Bot API. Rules and per-channel mutes live in
  `settings.notifications`. Each member's email switches live in
  `team_members.preferences.notifications`.
- `runNotifications()` runs in every tick (with the admin client) and does two things.
- **Hot-lead alerts:**
  - Candidates are leads found in the last 48 hours that score at least the threshold,
    are not do-not-contact and are not samples. At most 5 per run.
  - Each lead is claimed by inserting a `lead_events` row of type `alert_sent` before
    anything is sent, so overlapping ticks can't double-send.
  - If every channel fails, the claims are deleted and the next tick retries.
- **Morning digest:**
  - Due from the chosen local hour for 6 hours.
  - Claimed by inserting the `settings` row `digest_sent.YYYYMMDD`. The primary key
    makes it once a day. Claims older than 14 days are removed.
  - Contents: yesterday's numbers, the top N open hot leads from the last 14 days, and
    open tasks due by the end of today, grouped by assignee.
  - Each member's email is personalised with their own follow-ups. Slack and Telegram
    get one team message.
- Every send goes through `fetchWithRetry()`, which retries 408/429/5xx and network
  errors, honours `Retry-After` and times out each attempt. Results and the last error
  are saved in `settings.notification_state` for the Settings page.
- Lead text is escaped for each format (HTML, Slack mrkdwn, Telegram HTML).
- Demo mode never sends.

## Settings and compliance (Phase 6)

No migration: Phase 6 edits rows that earlier phases already read.

**Workspace repo** (`src/lib/workspace/`). `WorkspaceRepo` has a Supabase and a demo
implementation, like `OutreachRepo`. Pure modules hold the rules so the browser and the
server action check the same zod schemas:

| Module | What it holds |
| --- | --- |
| `icps.ts` | ICP form schema, list parsing (one per line or comma), slugs that fit the `icps.slug` check, row mapping |
| `rules.ts` | Scoring schema (Warm < Hot, factors 0–1), preview of three sample leads, outreach rules (follow-up days, daily limits, assignment, brand voice), AI settings (models must have a price in `config/ai.ts`), monthly spend summary and straight-line projection |
| `keys.ts` | Which integrations are configured, from env vars. Returns states and hints only, never a value or part of one |
| `dnc.ts` | Do-Not-Contact normalisation (email and domain lowercase, phone as digits with country code), input parsing, and matching (a domain entry also matches subdomains and that domain's emails) |
| `opt-out.ts` | Signed opt-out tokens |

**Settings** (`/settings?tab=…`). Writes go through server actions that check the role
(admins for scoring, outreach, AI; managers and admins for ICPs) before RLS checks it
again. Scoring and `min_intent_score` are split across the `scoring` and `ai` settings
rows; outreach rules merge into `follow_up`, `daily_limits`, `assignment` and `brand`.
AI spend comes from the `ai_usage_monthly` view (security invoker, managers only).

**Do-Not-Contact list.**

- Adding entries upserts into `dnc_list` (`kind, value` unique, duplicates ignored),
  then sets `leads.is_dnc` on every lead whose company domain, company email/phone or
  contact email/phone matches, with a `dnc_hidden` event each. Leads with `is_dnc` are
  hidden from SDRs by RLS and filtered out of the feed, lists, exports, alerts and
  enrichment for everyone.
- Removing an entry (managers) un-hides only leads that no other remaining entry
  matches, with a `dnc_unhidden` event.
- Shared email providers (gmail.com…) are refused as domains.
- The ingest pipeline and enrichment already check new leads against the list.

**Opt-out links** (`/opt-out/<token>`, public in `src/lib/supabase/proxy.ts`).

- Token: `base64url(email) + "." + first 16 bytes of HMAC-SHA256(email)`, base64url.
  The HMAC key is derived from `OPT_OUT_SECRET`, else the Supabase secret key, with a
  fixed label. Verification is constant-time, so a link opts out only the address it was
  made for and can't be forged for another.
- The page needs a real click (link scanners that prefetch URLs don't opt anyone out),
  shows the address partly masked, and is `noindex` with `no-referrer`.
- The confirm action uses the admin client (`added_by` null) to add the email and hide
  its leads.

**Data requests.** Managers look up an email, domain or phone across companies,
contacts and leads, with provenance from `companies.enrichment` and
`contacts.data_source/source_url`. Erase blocks first, then clears the person fields on
matched leads (all of a domain's leads for a domain request) with a
`personal_data_erased` event, deletes matching contacts and clears matching company
email/phone/WhatsApp. Companies and the public post stay.

**Run collectors now** (`.github/workflows/collect.yml`). `workflow_dispatch` only (a
schedule is commented out), `POST`s `/api/cron/tick` with `Authorization: Bearer
CRON_SECRET` (32+ characters, compared in constant time) and explains 401/503 answers.

## Front end

- Next.js App Router with Partial Prerendering. The page shell is static and instant,
  and the per-user feed streams in inside `<Suspense>`, behind a skeleton.
- `src/proxy.ts` refreshes the Supabase session and sends signed-out users to `/login`.
- **Demo mode** turns on when Supabase is not configured or `NEXT_PUBLIC_DEMO_MODE=true`.
  It swaps in `DemoFeedSource`, which serves generated sample leads with simulated
  realtime, behind the same `FeedSource` interface as `SupabaseFeedSource`. The UI
  and the end-to-end tests run without any accounts.
- Design: a glossy light theme from the logo colours (ink, blue → cyan), Inter,
  glass surfaces and motion that respects `prefers-reduced-motion`. All colours are
  CSS tokens in `globals.css`, so a dark theme is a single block.
