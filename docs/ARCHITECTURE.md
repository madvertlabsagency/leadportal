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

Phase 1 ships everything from `leads` rightwards: the schema, security, the feed UI
and realtime delivery. A fake-lead script feeds it. Phases 2–3 build the collectors,
dedupe, classification and enrichment on the left.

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
| Contactability | 0.55 + 0.10 per reachable channel, maximum 1.0. A LinkedIn *search* link does not count. |
| Tiers | Hot ≥ 75, Warm ≥ 50, otherwise Cold |

Each lead stores its `score_breakdown`, so the portal can show *why* a lead scored as
it did.

## Scheduling collectors

**Decision: Supabase `pg_cron` + `pg_net` call a protected Next.js endpoint
(`/api/cron/collect`, guarded by `CRON_SECRET`). The `raw_signals` table acts as the
work queue. A GitHub Actions `workflow_dispatch` workflow is a manual backup ("run
now").**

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

## AI

| Use | Model (configurable) | Estimate |
| --- | --- | --- |
| Classify and extract a signal | `claude-haiku-5-5` | ~1,500 input + 300 output tokens ≈ **$0.0003 per signal**, so 10,000 signals a month is about **$3** |
| Draft outreach (email, LinkedIn, WhatsApp) | `claude-sonnet-5-5` | ~3,000 input + 1,000 output tokens ≈ **$0.016 per lead**, so 500 leads a month is about **$8** |

- Model names live in `src/config/ai.ts` and the `ai` settings row, never in the code
  that calls them.
- A free keyword pre-filter drops obvious non-matches before any AI call.
- Every call is recorded in `ai_usage`. When the monthly budget
  (`settings.ai.monthly_budget_usd`, default $25) is reached, the pipeline switches to
  **rules-only mode**, which uses keyword scoring only. Rules-only mode can also be
  turned on by hand.
- AI output is parsed with zod. Malformed output is retried, then the signal is marked
  failed. Malformed output is never inserted.

## Connectors and compliance

Every connector lives in `connectors/` and implements the same interface:

```ts
interface Connector {
  kind: SourceKind;
  fetch(ctx: { since: Date; config: unknown; log: Logger }): Promise<RawSignal[]>;
}
```

The framework handles on/off, the schedule, retries with backoff, structured logs,
`source_runs` history, an identifying `User-Agent` (`src/config/app.ts`; it gets a contact URL once the site is live),
robots.txt and rate limits.

Rules every connector must meet. They are checked against each source's current
terms before it is written (Phase 2):

- Only official APIs, public RSS/JSON feeds, or pages whose terms allow automated
  access.
- Never scrape LinkedIn, Upwork, Facebook or Instagram. No personal logins, no
  CAPTCHA or rate-limit bypassing. LinkedIn appears only as a link: a known public
  profile URL, otherwise a LinkedIn search URL, labelled as such.
- Store business contact information only. Emails must be publicly published. Pattern
  guesses are labelled `guessed`, and only the domain's MX record is checked.
- **X (Twitter)** is disabled by default: its API needs a paid plan.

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
