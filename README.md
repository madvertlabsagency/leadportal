# Madvert Labs — Intent Lead Portal

A private portal for the Madvert Labs team. It finds businesses that are **publicly
asking for help right now**, such as a solar installer in Texas posting "our cost per
lead is killing us", or a Dubai fit-out studio hiring a "Meta ads specialist". It
shows them in a live feed with every public way to reach them.

**Only intent leads.** A business appears only when there is a public signal of need,
quoted word for word with a link to the source. It never builds cold lists.

![Live Feed](docs/images/live-feed.png)

| Phase | What it delivers | Status |
| --- | --- | --- |
| 1 | Project setup, database, sign-in (password or email link), Team page, starting ICPs, Live Feed with realtime | ✅ Done |
| 2 | Connector framework (Reddit, RSS, Google Alerts, manual capture), AI classification, dedupe | Next |
| 3 | Enrichment, scoring, full contact row | |
| 4 | Lead detail, AI outreach drafts, pipeline, tasks, assignment | |
| 5 | Analytics, CSV/XLSX/PDF export, Google Sheets sync, notifications | |
| 6 | Settings, compliance center, source health, polish, Vercel deploy and scheduled jobs | |

---

## Contents

1. [Try it in 2 minutes (demo mode)](#1-try-it-in-2-minutes-demo-mode)
2. [Connect your Supabase database](#2-connect-your-supabase-database)
3. [Watch realtime work with fake leads](#3-watch-realtime-work-with-fake-leads)
4. [Invite your team](#4-invite-your-team)
5. [Edit your ICPs](#5-edit-your-icps)
6. [Deploy to Vercel](#6-deploy-to-vercel)
7. [GitHub Actions](#7-github-actions)
8. [Google service account (Phase 5)](#8-google-service-account-phase-5)
9. [Running costs](#9-running-costs)
10. [Data and compliance rules](#10-data-and-compliance-rules)
11. [Troubleshooting](#11-troubleshooting)
12. [For developers](#12-for-developers)

---

## 1. Try it in 2 minutes (demo mode)

Demo mode runs the whole portal on made-up sample leads, with new ones "arriving"
every few seconds. It needs no accounts, so you can see the design and feel of the
feed straight away.

1. Install **Node.js 22 or newer** from <https://nodejs.org> (choose the "LTS" button).
2. Open a terminal in this folder and run:

   ```bash
   npm install
   ```

3. Start the portal:

   ```bash
   npm run dev
   ```

4. Open <http://localhost:3000>.

What to look for:

- New sample leads slide in at the top with a **NEW** tag. If you have scrolled down,
  a "N new leads" button appears instead, so the page never jumps under you.
- Each card shows the **exact quote** that proves intent, a score (🔥 Hot / Warm /
  Cold), the ICP and the source.
- The row of round icons is every way to reach them: LinkedIn, email, phone,
  WhatsApp, website, X, Instagram, Facebook and the original post. Greyed icons mean
  "not found". Clicking email or phone copies it; the rest open in a new tab.
- Filter by ICP and score, or search with <kbd>/</kbd>.
- Keyboard: <kbd>J</kbd>/<kbd>K</kbd> move between leads, <kbd>E</kbd> emails,
  <kbd>L</kbd> opens LinkedIn, <kbd>O</kbd> opens the original post.
- The speaker button plays a chime for new warm and hot leads. The bell button shows a
  browser notification for new leads while the portal is in a background tab.

All demo companies, people, emails (`*.example`) and phone numbers (`555-01xx`) are
fictional and cannot reach a real person.

---

## 2. Connect your Supabase database

Supabase is the free database, sign-in and realtime service the portal runs on.
Expect this to take about 15 minutes.

### 2.1 Create the project

1. Sign up at <https://supabase.com> and click **New project**.
2. Pick a name (for example `madvert-leads`), set a strong database password (save it
   in your password manager) and choose the region closest to your team.

### 2.2 Create the tables

1. In the left sidebar open **SQL Editor** → **New query**.
2. Open the file [`supabase/setup.sql`](supabase/setup.sql) from this project, copy
   **all** of it, paste it into the editor and click **Run**.
3. You should see "Success. No rows returned". This created every table, the security
   rules, the three starting ICPs, the source list and the default settings.

Run it **once**. If it is run again by mistake, it stops at the first "already exists"
error and changes nothing. It also records its migrations, so if you connect Supabase
to GitHub (**Integrations → GitHub**), later database updates can be applied
automatically without re-running these.

### 2.3 Create your admin account

Sign-in is **invite-only**. The database itself refuses anyone whose email was not
invited.

1. In a new SQL query, run this with your own email:

   ```sql
   insert into public.team_invites (email, role) values ('you@yourcompany.com', 'admin');
   ```

2. Open **Authentication → Users → Add user → Create new user**. Enter the same email
   and a password, tick **Auto Confirm User** and click **Create user**.

You can now sign in with that email and password. Everyone else is added from the
portal's **Team** page (step 4). Change your password any time from **Account**:
click your name at the bottom of the sidebar.

### 2.4 Sign-in settings

1. Open **Authentication → URL Configuration**.
   - **Site URL:** `http://localhost:3000` for now. Change it to your live address
     after you deploy (step 6).
   - **Redirect URLs:** add `http://localhost:3000/**`. After deploying, also add
     `https://YOUR-APP.vercel.app/**`.
2. Keep **email sign-in** turned on and leave "Allow new users to sign up" **on**.
   Uninvited people are still blocked: the invite check in step 2.3 does that.

### 2.5 Email delivery (optional: only for "Email link" sign-in)

Passwords work without any email setup. To also let people sign in with an emailed
link, connect an email sender. Supabase's built-in sender is only for testing: it is
heavily rate-limited and may only deliver to your own Supabase account's addresses. For
real use, connect a free sender such as **Resend**:

1. Create a Resend account, verify your domain and create an API key.
2. In Supabase open **Authentication → Emails → SMTP Settings**, turn on custom SMTP
   and enter:
   - Host `smtp.resend.com`
   - Port `465`
   - Username `resend`
   - Password: your Resend API key
   - Sender: an address on your verified domain, such as `portal@yourcompany.com`

**Optional: sign in from another device.** By default the sign-in link only works in
the browser where you asked for it. To let people request the link on a laptop and
open it on a phone, go to **Authentication → Emails → Magic Link** and change the
link in the template to:

```html
<a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email">Sign in to the Lead Portal</a>
```

### 2.6 Connect the portal

1. Open **Project Settings → API Keys**.
2. In this folder, copy `.env.example` to a new file called `.env.local` and fill in:

| Variable | Where to find it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → Data API → Project URL (`https://xxxx.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | API Keys → **Publishable key** (`sb_publishable_…`). The older "anon" key also works. |
| `SUPABASE_SECRET_KEY` | API Keys → **Secret key** (`sb_secret_…`), or the older `service_role` key |

> ⚠️ The **secret key** can read and change everything. Never paste it into chat,
> email or code, and never give it a `NEXT_PUBLIC_` name. `.env.local` is already
> excluded from git.

3. Restart `npm run dev`, open <http://localhost:3000> and sign in with the email and
   password from step 2.3. You land on the Live Feed. It is empty until leads arrive.

---

## 3. Watch realtime work with fake leads

Real collectors arrive in Phase 2. Until then, this script inserts realistic sample
leads into your database every few seconds, so you can watch them appear live on
every open screen:

```bash
npm run fake:leads
```

Options: `npm run fake:leads -- --count 20 --interval 2` gives 20 leads, 2 seconds
apart. Every fake lead is marked **Sample** and uses fictional `.example` domains.

To remove all of them again:

```bash
npm run fake:clear
```

---

## 4. Add your team

Admins open **Team** in the sidebar and click **Add teammate**:

1. Enter their name and work email and pick a role.
2. Keep **Set a password**. A strong temporary password is generated for you.
3. Click **Add to team**, then **Copy details** and send them the sign-in details
   privately, for example on WhatsApp.

They sign in straight away and can change the password from **Account**.

The other option, **Email link**, only invites the email; they then sign in with an
emailed link (needs step 2.5).

On the Team page an admin can also:

- change someone's role,
- set a new password if someone forgets theirs (the key icon),
- deactivate someone, which signs them out and blocks sign-in while keeping their
  history. Reactivate them any time.

Adding people with a password needs `SUPABASE_SECRET_KEY` on the server (step 2.6 and
step 6).

| Role | Can do |
| --- | --- |
| **SDR** | See leads; claim unowned leads; work their own leads. Cannot take another rep's lead or see do-not-contact leads. |
| **Manager** | Everything an SDR can, plus assign or reassign leads, override locks, edit ICPs and sources, and see AI usage. |
| **Admin** | Everything, plus change settings, the team, roles and passwords. |

---

## 5. Edit your ICPs

Nothing about the target customers is hard-coded. Each ICP (ideal customer profile)
is a row you can change. There are three to start: **Solar — USA**, **Interior
Design — UAE** and **Real Estate — UAE**.

The Settings screen arrives in Phase 6. Until then, edit them in Supabase:
**Table Editor → icps**.

| Column | Meaning |
| --- | --- |
| `name`, `geography` | Display name and region label |
| `countries`, `cities` | Where these businesses are (`US`, `AE`…) |
| `industry_keywords` | Words that show the business is in this industry |
| `intent_keywords` | Words that show they need help now ("need more leads", "hiring media buyer"…) |
| `negative_keywords` | Words that disqualify a post: job-seekers, agencies selling, homeowners |
| `is_active` | Turn the ICP on or off |
| `color` | Colour of its badge in the feed |

To add a new ICP, insert a new row: copy an existing one and change the values.

---

## 6. Deploy to Vercel

1. Push this project to GitHub (it is already there if you are reading this on
   GitHub).
2. Sign in at <https://vercel.com> with GitHub → **Add New → Project** → import the
   repository. Keep the defaults.
3. Under **Environment Variables**, add the same three values as in `.env.local`
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
   `SUPABASE_SECRET_KEY`). Mark the secret key **Sensitive**. Another way: in Supabase
   go to **Integrations → Vercel** and link this Vercel project, which copies the keys
   across automatically. Make sure it is linked to the right Vercel project.
4. Click **Deploy**. When it finishes, copy your address (for example
   `https://madvert-leads.vercel.app`).
5. Back in Supabase **Authentication → URL Configuration**, set **Site URL** to that
   address and add `https://madvert-leads.vercel.app/**` to Redirect URLs.

> **Plan note.** Vercel's free *Hobby* plan is for non-commercial use only. An agency
> portal is commercial use, so plan for **Vercel Pro ($20/month)** when you go live,
> or ask us to deploy to a free host that allows commercial use instead.

Phase 6 adds the scheduled collector jobs and their extra variables
(`CRON_SECRET`, `ANTHROPIC_API_KEY`).

---

## 7. GitHub Actions

Every push runs the checks automatically: type checks, lint, unit tests, database
security tests, a production build, and an end-to-end test of the Live Feed. See the
**Actions** tab on GitHub. **No secrets are needed for this.**

Collector scheduling uses Supabase (see
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#scheduling-collectors)). A manual
"run collectors now" GitHub workflow comes in Phase 6. It will need two repository
secrets (**Settings → Secrets and variables → Actions**):

| Secret | Value |
| --- | --- |
| `APP_URL` | Your Vercel address |
| `CRON_SECRET` | The same random value you set in Vercel |

---

## 8. Google service account (Phase 5)

Not needed yet. In Phase 5 the portal mirrors leads into a Google Sheet using a
*service account*, a robot Google user that only sees sheets you share with it.
You will:

1. Create a project at <https://console.cloud.google.com> and enable the **Google
   Sheets API**.
2. Go to **IAM & Admin → Service Accounts → Create service account**, then **Keys →
   Add key → JSON** and download the file.
3. Share your Google Sheet with the service account's email (`…@….iam.gserviceaccount.com`)
   as **Editor**.
4. Add `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` and `GOOGLE_SHEET_ID` to
   Vercel. Exact steps come with Phase 5.

---

## 9. Running costs

| Service | Cost |
| --- | --- |
| Supabase Free | $0. 500 MB database, plenty for years of leads. Free projects pause after 7 days with no activity; the scheduled collectors (Phase 2+) keep it awake. |
| Vercel | $0 on Hobby for testing; Pro is $20/month for commercial use (see step 6) |
| GitHub Actions | $0 |
| Email (Resend free tier) | $0 at team scale |
| Anthropic API (Phase 2+) | Only paid item. Roughly **$5–15 a month** for about 10,000 signals classified and 500 outreach drafts. A monthly budget cap and a free "rules-only mode" live in Settings. |
| X (Twitter) connector | **Off.** X's API is paid. It stays off until you decide it is worth the price. |

---

## 10. Data and compliance rules

These are built into the system, not just guidelines:

- **Public intent only:** official APIs, public RSS/JSON feeds and pages whose terms
  allow automated access. Each connector's terms are checked before it is built.
- **Never** scrapes LinkedIn, Upwork, Facebook or Instagram, never logs in with a
  personal account, and never bypasses CAPTCHAs or rate limits. LinkedIn is used
  only as a *link*: a known public profile URL, otherwise a LinkedIn search link.
- The bot identifies itself with a User-Agent and respects `robots.txt` and rate
  limits.
- **Business contact information only.** No home addresses or private data. Emails
  must be publicly published; any guessed email is clearly labelled **guessed** and
  only its domain's mail server is checked.
- Do-not-contact list: leads on it are hidden from SDRs.
- Every change to a lead is written to an activity log that cannot be edited.
- Keys live only in environment variables and are never committed.

---

## 11. Troubleshooting

| Problem | Fix |
| --- | --- |
| "Wrong email or password" | Check for typos. An admin can set a new password on the Team page (key icon). |
| "This email isn't on the Madvert team list yet" | The email has no invite. Run the `team_invites` insert (step 2.3 or 4) with the exact address. |
| "That sign-in link has expired or was already used" | Links expire and work only once. Request a new one, in the same browser (or set up the template in 2.5). |
| No sign-in email arrives | Check spam, then set up custom SMTP (step 2.5). The built-in sender is very limited. |
| The feed says "Couldn't load the feed … tables don't exist yet" | Run `supabase/setup.sql` (step 2.2). |
| "Your account isn't active on the Madvert team" | An admin set `is_active = false` on your team member row, or your invite was removed. |
| The status pill says "Reconnecting…" | Usually a network hiccup that recovers on its own. If it stays, check that the project is not paused in Supabase. |
| You want the demo back | Set `NEXT_PUBLIC_DEMO_MODE=true` in `.env.local` and restart. |

---

## 12. For developers

Stack: Next.js 16 (App Router, Turbopack, Partial Prerendering), React 19,
TypeScript strict, Tailwind CSS 4, Radix UI, lucide, zod 4, Supabase (Postgres, RLS,
Auth, Realtime), Vitest and Playwright. The design is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
npm run dev          # start on http://localhost:3000
npm run check        # typecheck + lint + unit tests
npm run test:db      # migrations + seed + RLS tests on a throwaway local Postgres 15+
npm run test:e2e     # Playwright end-to-end test of the Live Feed (demo mode)
npm run build        # production build
npm run db:bundle    # regenerate supabase/setup.sql after editing migrations or seed
```

```
src/app/                 routes: (portal)/ feed, team/, account/; login/, auth/callback, auth/signout
src/components/feed/     Live Feed UI: lead card, contact row, score badge, toolbar
src/components/ui/       design-system primitives (button, badge, tooltip…)
src/lib/leads/           scoring, contact channels, formatting, feed row parsing
src/lib/feed/            feed data sources (Supabase realtime + demo), filters, alerts
src/lib/supabase/        browser / server / admin clients and session refresh
src/config/              app and AI model configuration
supabase/migrations/     SQL migrations (schema, security, automation)
supabase/seed.sql        starting ICPs, sources, settings
supabase/setup.sql       generated: migrations + seed in one paste-able file
scripts/                 fake lead generator, SQL bundler, database test runner
e2e/                     Playwright tests
```

Conventions:

- Every new table gets RLS in a migration and a test in `supabase/tests/rls.test.sql`.
- Run `npm run db:bundle` after changing SQL. A unit test fails if `setup.sql` is stale.
- Collectors, AI and the admin client are server-only. Nothing secret goes in a
  `NEXT_PUBLIC_` variable.
