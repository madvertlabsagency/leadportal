# Madvert Labs — Intent Lead Portal

A private portal for the Madvert Labs team. It finds businesses that are **publicly
asking for help right now**, such as a solar installer in Texas posting "our cost per
lead is killing us", or a Dubai fit-out studio hiring a "Meta ads specialist". It
shows them in a live feed with every public way to reach them. It installs as an app
on phones and laptops ([how](#install-it-as-an-app-phones-and-laptops)).

**Only intent leads.** A business appears only when there is a public signal of need,
quoted word for word with a link to the source. It never builds cold lists.

![Live Feed](docs/images/live-feed.png)

| Phase | What it delivers | Status |
| --- | --- | --- |
| 1 | Project setup, database, sign-in (password or email link), Team page, starting ICPs, Live Feed with realtime | ✅ Done |
| 2 | Connectors (Google Alerts, RSS, Reddit, manual capture + bookmarklet), AI classification, dedupe, automatic collection, Source health | ✅ Done |
| 3 | Enrichment from public company websites, decision makers, LinkedIn links, labelled email guesses, re-scoring, full contact row with one-click copy | ✅ Done |
| 4 | Lead page with decision makers, outreach tracking (including LinkedIn messages you send yourself), day-3/day-7 follow-up reminders, reply outcomes, AI drafts and message scoring, templates, pipeline board, tasks, leads table, team assignment | ✅ Done |
| 5 | Analytics, CSV/Excel/PDF export, Google Sheets mirror, morning digest and hot-lead alerts by email, Slack and Telegram, Settings → Notifications | ✅ Done |
| 6 | Settings (ICPs, scoring, outreach rules, AI budget and keys), Compliance center (Do-Not-Contact list, opt-out links, data requests), source retry, "Run collectors now" workflow | ✅ Done |

---

## Contents

1. [Try it in 2 minutes (demo mode)](#1-try-it-in-2-minutes-demo-mode)
2. [Connect your Supabase database](#2-connect-your-supabase-database)
3. [Watch realtime work with fake leads](#3-watch-realtime-work-with-fake-leads)
4. [Add your team](#4-add-your-team)
5. [Edit your ICPs](#5-edit-your-icps)
6. [Collect leads automatically (Phase 2)](#6-collect-leads-automatically-phase-2)
7. [Contact details and lead score (Phase 3)](#7-contact-details-and-lead-score-phase-3)
8. [Outreach tracking, follow-ups and pipeline (Phase 4)](#8-outreach-tracking-follow-ups-and-pipeline-phase-4)
9. [Deploy to Vercel](#9-deploy-to-vercel)
10. [GitHub Actions](#10-github-actions)
11. [Analytics, exports, Google Sheets and notifications (Phase 5)](#11-analytics-exports-google-sheets-and-notifications-phase-5)
12. [Settings and the Compliance center (Phase 6)](#12-settings-and-the-compliance-center-phase-6)
13. [Running costs](#13-running-costs)
14. [Data and compliance rules](#14-data-and-compliance-rules)
15. [Troubleshooting](#15-troubleshooting)
16. [For developers](#16-for-developers)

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
   rules, the six starting ICPs, the source list and the default settings.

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
     after you deploy (step 9).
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

Real collectors run from Phase 2 (step 6). To see realtime without waiting for them,
this script inserts realistic sample leads into your database every few seconds, so
you can watch them appear live on every open screen:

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
step 9).

| Role | Can do |
| --- | --- |
| **SDR** | See leads; claim unowned leads; work their own leads. Cannot take another rep's lead or see do-not-contact leads. |
| **Manager** | Everything an SDR can, plus assign or reassign leads, override locks, edit ICPs and sources, and see AI usage. |
| **Admin** | Everything, plus change settings, the team, roles and passwords. |

---

## 5. Edit your ICPs

Nothing about the target customers is hard-coded. Each ICP (ideal customer profile)
is a row you can change. There are six to start, taken from the Madvert ICP playbook:

| ICP | Markets | Share of AI searches |
| --- | --- | --- |
| Real Estate | Dubai / UAE, UK, USA | 30% |
| Interior Design & Fit-Out | Dubai / UAE, USA, UK | 30% |
| Solar & Renewable Energy | USA, UK, UAE | 20% |
| HVAC & Home Improvement | USA, UK | 10% |
| Other Service Businesses | UAE & GCC, USA, UK | 5% |
| eCommerce & DTC Brands | UAE & GCC, USA, UK | 5% |

If the ICP list is ever completely empty (for example, the starting data was never
loaded), the portal adds these six by itself the next time it runs or a page opens.
Nothing you have changed is ever overwritten. To stop using an ICP, switch it off
(`is_active`) rather than deleting it.

Edit them in **Settings → ICPs** (admins and managers): change the keywords, add a new
ICP with **Add ICP**, or pause one with its switch. Changes apply from the next
collection run. Step 12.1 explains each field. The same data is in Supabase
**Table Editor → icps** if you ever need it:

| Column | Meaning |
| --- | --- |
| `name`, `geography` | Display name and region label |
| `countries`, `cities` | Where these businesses are (`US`, `AE`…) |
| `industry_keywords` | Words that show the business is in this industry |
| `intent_keywords` | Words that show they need help now ("need more leads", "hiring media buyer"…) |
| `negative_keywords` | Words that disqualify a post: job-seekers, agencies selling, homeowners |
| `is_active` | Turn the ICP on or off |
| `color` | Colour of its badge in the feed |

To add a new ICP, use **Settings → ICPs → Add ICP**.

---

## 6. Collect leads automatically (Phase 2)

From Phase 2 the portal finds posts by itself. Its main source is an **AI web search
agent**: Claude searches the internet for fresh posts where businesses in your ICPs ask
for leads, an agency or a media buyer. It needs no setup beyond your Anthropic key. Google
Alerts and RSS feeds are optional extra sources. Every few minutes the portal checks
which sources are due. It removes duplicates, screens each post with keyword rules, and has Claude
(AI) decide whether it is a real business that needs leads, ads or an agency. Good
fits appear in the Live Feed as scored leads. Each rejected post keeps the reason it
was rejected.

```
Sources ──► duplicate check ──► keyword screen ──► AI check (Claude) ──► score ──► Live Feed
 AI web search · Google Alerts · RSS · Capture   (free rules if no key)
```

Do these steps once, in order. They take about 15 minutes.

### 6.1 Apply the Phase 2 database update

1. Open this file on GitHub:
   [`supabase/migrations/20261210000001_pipeline.sql`](supabase/migrations/20261210000001_pipeline.sql).
   Click **Raw**, then select all and copy.
2. In Supabase go to **SQL Editor → New query**, paste it, and click **Run**. You
   should see *Success*. It is safe to run again.

Until you do this, **Source health** shows an orange "One database update is
waiting" box.

### 6.2 Add your Anthropic key (AI filtering)

1. At <https://console.anthropic.com> go to **API Keys → Create Key** and copy it.
   Set a monthly spend limit under **Billing**.
2. In Vercel go to your project's **Settings → Environment Variables → Add**. Name:
   `ANTHROPIC_API_KEY`. Value: the key. Tick **Sensitive**, then **Save**.
3. Go to **Deployments**, then ⋯ on the latest one, then **Redeploy**.

> Never paste the key into a chat, an email or GitHub. It only goes into Vercel.

Without a key the portal still works in **rules-only mode**: free keyword rules,
fewer and less accurate leads. **Source health → AI classification** shows which mode
is on and how much has been spent this month. The portal stops using AI by itself at
the monthly budget, which is **$25** by default. An admin changes the budget, switches
rules-only mode on or off, and picks the models in **Settings → AI & keys** (step 12.1).
The same tab shows this month's spend and an estimate for the whole month.

### 6.3 Turn on automatic collection

1. In Supabase go to **Database → Extensions** and make sure **pg_cron** and
   **pg_net** are on. Step 6.1 tries to switch them on for you.
2. In the portal, as an admin, go to **Source health → Automatic collection → Turn
   on**. Choose **every 10 minutes** and click **Save schedule**.

That's all. Supabase now calls the portal's `/api/cron/tick` address on that
schedule, using a secret token it keeps in Supabase Vault. There is nothing to copy.
Each source still runs only as often as its own **Check every** setting. The panel
shows when the last automatic run happened.

**AI web search starts with it.** Every 3 hours it picks one ICP and one market and runs
up to 3 web searches for fresh posts from the last 7 days. ICPs take turns by priority
(Real Estate and Interior Design 30% each, Solar 20%, HVAC 10%, Other services and
eCommerce 5% each), and each ICP's turns are split by market: **UAE & GCC 50%, USA 30%,
UK 20%** (only the markets that ICP covers). It looks for businesses that need what
Madvert sells: more or better leads, fewer missed calls, a CRM or follow-up system, a
website that converts, lower ad costs, an agency, or a marketer to hire. It keeps only links the search really returned, uses the
exact text the search quoted from the page as evidence, and never uses LinkedIn,
Facebook, Instagram, Upwork, X or Reddit. Each find then goes through the normal
duplicate and AI checks. To try it straight away, use **Source health → AI web search
→ Run now** (pressing it again a minute later searches the next ICP or market). To change
how often it runs, how many searches, the **ICP priorities** (Off switches one off), the
**market split** or an extra direction ("focus on Texas"), use **Edit**, which also shows
each ICP's share and the monthly cost.

**AI job board search runs next to it.** Every 6 hours it picks one ICP and one market the
same way and searches only job sites for a business in that ICP hiring a media buyer,
performance or digital marketer, marketing manager, SEO or CRM specialist: work Madvert
can do instead. Job sites searched:

| Market | Job sites |
| --- | --- |
| UAE & GCC | Indeed (ae., sa., qa.… indeed.com), Bayt, GulfTalent, Naukrigulf, Laimoon, Glassdoor UAE |
| USA | Indeed, ZipRecruiter, Glassdoor, SimplyHired, Monster, Built In, Wellfound |
| UK | Indeed UK, Reed, Totaljobs, CV-Library, Glassdoor UK, Jobsite |
| Every market | Company careers pages on Greenhouse, Lever, Ashby, Workable and SmartRecruiters |

Add more sites (for example a local board) in **Edit → More job sites**. Agencies and
recruiters hiring for unnamed clients are skipped. Job ads from the last 14 days count.

**How Indeed is covered:** Indeed closed its public job-search (Publisher) API to new
developers, and its terms forbid bots, as do Glassdoor's, Bayt's and Naukrigulf's. So the
portal **never opens these sites itself**, and its own HTTP client refuses them. Claude's web
search, Anthropic's official search, finds their public job ads the way a person searching
would. We keep only the link, the job title and the text the search quoted. You open the
link in your browser.

*Optional:* to run collection from somewhere else (the GitHub workflow in step 12.3,
Vercel Cron, an uptime monitor), add a random `CRON_SECRET` of at least 32 characters in
Vercel. Then call
`https://YOUR-ADDRESS/api/cron/tick` with the header
`Authorization: Bearer YOUR-CRON_SECRET`.

### 6.4 Add Google Alerts feeds (optional, free)

1. Go to <https://www.google.com/alerts> and type a phrase in quotes, for example
   `"need solar leads"`.
2. Click **Show options**. Set **How often** to *As-it-happens* and **Deliver to**
   to **RSS feed**, then click **Create Alert**.
3. Click the orange **RSS** icon next to the new alert and copy the address it opens
   (it starts with `https://www.google.com/alerts/feeds/`).
4. In the portal go to **Source health → Google Alerts → Edit → Add feed**. Paste
   the address, pick the ICP it is about, click **Test**, then **Save**.

Repeat for 5–10 phrases per ICP. The Edit window suggests phrases for each ICP, such as
`"solar" "need more leads"` and `"interior design" Dubai "marketing agency"`.

### 6.5 Add RSS feeds

**Source health → RSS / Atom feeds → Edit** takes any public feed: industry news,
forums, job boards or press releases that publish RSS. Use **Test** to check a
feed first. The portal refuses LinkedIn, Facebook, Instagram, Upwork and X feeds,
because those sites do not allow automated collection.

### 6.6 Reddit (needs Reddit's approval)

Reddit only allows its official API, after you register an app and Reddit approves it.
**Commercial use needs a separate agreement with Reddit**
([TechCrunch](https://techcrunch.com/2024/05/09/reddit-locks-down-its-public-data-in-new-content-policy-says-use-now-requires-a-contract/),
[overview](https://redditapis.com/blogs/reddit-api-commercial-use-licensing-explained-2026)).
That is why Reddit is **off**. If you want it:

1. Signed in to Reddit, go to <https://www.reddit.com/prefs/apps> and click **create
   another app**. Choose **web app** and use your portal address as the redirect URL.
2. Request Data API access from Reddit and wait for approval. For an agency, ask about
   commercial terms.
3. Once approved, add `REDDIT_CLIENT_ID` (the code under the app name),
   `REDDIT_CLIENT_SECRET` and `REDDIT_USERNAME` (your Reddit username) in Vercel,
   then redeploy.
4. In **Source health → Reddit → Edit**, check the subreddits, then switch Reddit
   on.

### 6.7 Capture posts by hand, with the bookmarklet

Some of the best signals are on sites the portal must never collect from, such as a
LinkedIn post or a Facebook group. A person can still save one they are looking at:

- **Capture** (left menu): paste the link and the post text, then click **Check &
  save**. It goes through the same duplicate and AI checks. You see straight away
  whether it became a lead and why. If you disagree with a rejection, click **Save as
  lead anyway**.
- **Bookmarklet:** on the Capture page, drag **Save to Madvert** onto your bookmarks
  bar. On any post, select the text and click it, and the Capture page opens already
  filled in. It only sends the link, title and the text you selected.

Only capture public business posts. Never paste private messages or personal details.

### 6.8 Test it

1. **Capture:** paste a link (any `https://` address) and this text:
   *"We're a residential solar installer in Phoenix, Arizona. Our shared leads are too
   expensive. Looking for a Meta ads agency to run Facebook ads for solar. Any
   recommendations?"* Click **Check & save**. You should see **New lead saved**, and
   the lead appears in the Live Feed in a second or two.
2. **AI web search:** go to **Source health → AI web search → Run now**. It takes up
   to a minute. A new line appears under **Recent runs**: click it to see which ICP and
   market were searched (for example "Searching for Real Estate in UAE & GCC") and how
   many possible leads were found. They show up in the Live Feed once
   checked, usually within one or two runs.
3. **AI job board search:** **Source health → AI job board search → Run now**. The run
   log shows the ICP and market, and how many job ads were found.
4. **Automatic:** after 10–20 minutes, **Automatic collection** shows
   "Last run … ago".

### 6.9 Which sources, and why

| Source | Status | Terms |
| --- | --- | --- |
| AI web search | ✅ On | Anthropic's official web search tool for Claude. The portal fetches nothing itself. Forbidden platforms and Reddit are excluded. |
| AI job board search (Indeed, Bayt, GulfTalent, Reed, ZipRecruiter…) | ✅ On | Same official search, limited to job sites. These boards have no public search API ([Indeed's Publisher API is closed to new developers](https://100hires.com/indeed-api.html)) and their terms bar bots ([Indeed](https://conductatlas.com/platform/indeed/indeed-terms-of-service/provision/CA-P-028619/prohibition-on-scraping-automated-access-and-bot-activity/), [Naukrigulf](https://naukrigulf.com/terms-and-conditions)), so the portal never opens them. Only links and the quoted text the search returned are kept. |
| Google Alerts | ✅ On | Google offers RSS delivery for Alerts ([how-to](https://zapier.com/blog/track-google-alerts-in-any-app/)). The portal still checks `robots.txt` on every request. |
| RSS / Atom feeds | ✅ On | Public feeds, published for automated readers. `robots.txt` is checked. |
| Manual capture | ✅ On | A person saves a post they are reading. No automated access. |
| Reddit | ⏸ Off | Official Data API only. Needs Reddit's approval, and a contract for commercial use (6.6). |
| X (Twitter) | ⏸ Off | Paid API only. |
| Job boards (Greenhouse, Lever, Ashby) by API | Planned | Public job-board APIs. AI job board search already finds these companies' job pages. |
| Hacker News | Not built | Free official API ([HN Algolia](https://hn.algolia.com/api)), but few posts match your ICPs. |
| LinkedIn, Facebook, Instagram, Upwork | 🚫 Never | Their terms forbid automated collection. They are used only as *links*, and Capture works by hand. |

The bot identifies itself as `MadvertLabsLeadPortal/1.0` and links to a public page
at `/bot`. That page explains what the bot does and how a site can block it. It
follows `robots.txt` ([Google's spec](https://developers.google.com/search/reference/robots_txt),
RFC 9309) and makes at most one request per second per site. It backs off on errors
and stops at each run's time limit. A source that fails 12 runs in a row switches
itself off and shows why.

---

## 7. Contact details and lead score (Phase 3)

**Nothing to set up:** no SQL to run and no new keys. Phase 3 works as soon as this
version is deployed.

After a lead is saved, the portal researches its company on the next automatic run
(usually within 10 minutes; **Source health → Run everything due** does it now). The
card fills in by itself, live.

### 7.1 What it does

1. **Finds the company's website.** It uses the site named in the post if there is
   one. Otherwise it tries the obvious addresses: for "Acme Realty" in the UAE, that's
   `acmerealty.ae` and `acmerealty.com`. It keeps a site only if its homepage really
   names the company, and never a parked or "for sale" page. If that fails, one
   **Claude web search** looks it up (about $0.02), and the site it names gets the
   same check.
2. **Reads a few public pages:** the homepage plus the contact, team and about pages
   (5 at most, once per company). It respects `robots.txt`, makes one request per
   second, and identifies itself as our bot.
3. **Keeps business details only:**
   - the email the company publishes (`info@`/`sales@` first);
   - phone and WhatsApp numbers, written in international format;
   - the office address;
   - links to the company's LinkedIn, X, Instagram and Facebook pages. These are
     links only: those sites are never opened.
4. **Finds decision makers:** the owner, founder, CEO, managing director or head of
   marketing. They come from the team/about page; when AI is on, Claude Haiku reads
   it (about $0.0003). If the site names no one, they come from public press via the
   web search. A name is kept only if it appears word for word in the source.
   Customers, testimonial authors and junior staff are left out.
5. **LinkedIn:** the exact profile only when the company's own page links to it.
   Otherwise you get a LinkedIn people search for "name + company", marked
   *LinkedIn search*.
6. **Email:** a published address is used as it is. If a decision maker has none, the
   portal makes **one guess** from the company's pattern:
   - It learns the pattern from addresses the company published, such as
     `sara.haddad@` → `omar.khalid@`. Otherwise it uses `first@`.
   - The guess is labelled **guessed**.
   - It only checks that the domain accepts email (its MX record). It never contacts
     the mail server and never sends test emails.
7. **Re-scores the lead** with the new contact channels.

### 7.2 What the card shows

| On the card | Meaning |
| --- | --- |
| Coloured icon | Found. Hover to see the value and where it came from. Clicking Email or Phone copies it; other icons open (Alt/⌥-click copies). |
| Grey icon | Not found |
| Amber dot on Email | A guessed address, not one the company published. Check it before relying on it. |
| Grey dot on LinkedIn | A search link, not a confirmed profile |
| Copy button at the end of the row | Copies everything at once (name, role, company, each channel) to paste into your CRM or notes |
| "Finding contacts…" | The company's website is still being researched |

**Source health → Contact enrichment** shows how many companies were researched, how
many have an email or phone, how many decision makers were found, and today's web
searches.

### 7.3 Lead score

```
Lead score (0–100) = intent × freshness × ICP fit × contactability
```

| Part | How it works (defaults) |
| --- | --- |
| Intent | Claude's 0–100 rating of how clearly the business needs help now |
| Freshness | Halves every 72 hours, never below 0.35 |
| ICP fit | 1.0 in one of the ICP's countries, 0.85 if unknown, 0.4 outside |
| Contactability | 0.55 with no way to reach them, +0.10 for each of email, phone, WhatsApp, LinkedIn profile and website, up to 1.0. A LinkedIn *search* link and an unverified guessed email don't count. |
| Badge | **Hot** 75+, **Warm** 50–74, **Cold** below 50 |

So a fresh, strong post (intent 80) in the right country with no contact details
scores 44 (Cold). Once its website, email, phone and WhatsApp are found, it scores
76 (Hot).

### 7.4 Test it

1. Open **Capture**, paste any link and a post that names a real business with a
   website, for example: *"We're Acme Solar (acmesolar.com) in Austin, Texas, looking
   for a Meta ads agency to get more homeowner leads."* Click **Check & save**.
2. Go to **Source health** and click **Run everything due**. The message says
   "Researched 1 company for contacts."
3. Back in the **Live Feed**, the card shows the website, and the email, phone and
   social icons the site publishes. Hover an icon to see where it was found, and try
   the copy button.

### 7.5 Options

These advanced options are in Supabase: **Table Editor → settings → `enrichment`**.
The lead score itself is set in **Settings → Scoring** (step 12.1).

| Option | Default | What it does |
| --- | --- | --- |
| `enabled` | true | Research companies at all |
| `guess_emails` | true | One pattern email for a decision maker with no published address (labelled guessed) |
| `ai_people` | true | Let Claude read team/about pages for decision makers |
| `web_search` | true | Use Claude web search when the website or the owner can't be found for free |
| `max_searches_per_day` | 10 | Most companies looked up by web search per day |
| `max_pages_per_site` | 5 | Pages read per company website |

---

## 8. Outreach tracking, follow-ups and pipeline (Phase 4)

![Lead page](docs/images/lead-detail.png)

Phase 4 turns the portal into the team's sales workspace. Every lead has its own page,
every message is logged (including LinkedIn messages you send from your own account),
and the portal reminds you to follow up when there's no reply.

### 8.1 Apply the Phase 4 database update (once, 1 minute)

1. Open [`supabase/migrations/20261211000001_outreach.sql`](supabase/migrations/20261211000001_outreach.sql)
   on GitHub, click **Raw**, then select all and copy.
2. In Supabase go to **SQL Editor → New query**, paste it and click **Run**. You should
   see *Success*. It is safe to run again.

It adds the outreach log, reply outcomes, follow-up scheduling, message templates and
saved views. Until you run it, the Live Feed, Capture and Source health keep working,
and the new pages show "The outreach database update hasn't been applied yet".

> Starting from an empty project instead? `supabase/setup.sql` (step 2.2) already
> includes it.

### 8.2 What's new, page by page

| Page | What you do there |
| --- | --- |
| **Lead page** (click **Open ↗** on a feed card, press **Enter** on a selected card, or click a row in Leads) | Everything about one business: why it's a lead (the quoted post and the score breakdown), its **decision makers** with LinkedIn links, business email and phone, the company, every message sent so far, replies, notes, tasks and the data-source record. Buttons: **Log outreach**, **Got a reply?**, change the stage, assign an owner, **Lock for 2h** so nobody else works it. |
| **Outreach** | **Add outreach you did outside the portal.** You messaged a founder directly on LinkedIn? Enter their name, role, LinkedIn link, company and what you sent. The portal creates the lead (or adds to the existing one for that company), logs the message and sets the reminder. Below that is the **outreach log**: who was pitched, by whom, on which platform, and whether they replied. Filter by platform, rep or outcome. |
| **Tasks** | Your follow-ups: **Overdue** (red), **Today**, **Next 7 days**. The red number on **Tasks** in the menu counts what's due. Each task has **Log follow-up**, **Got a reply**, **+1 day** and **Skip**. Managers can switch to **Whole team** to see each rep's workload. |
| **Pipeline** | A board from **New → Researching → Contacted → Connected → Replied → Meeting booked → Proposal → Won / Lost / Not a fit**. Drag cards between stages (on phones, use the menu on the card). Every move is saved and logged. |
| **Leads** | A sortable table of every lead with filters (ICP, score, stage, owner, reply, platform, country, dates, "follow-up due"), search, a column chooser, saved views and bulk actions (assign, change stage). The **Pitched outside the portal** view lists everyone you added on the Outreach page. |
| **Templates** | Reusable messages per platform, step and ICP, with `{first_name}`, `{company}`, `{city}` and `{their_problem}` placeholders. **Score with AI** grades each template for the business it's meant for. **Check a message** scores any message you paste. |

### 8.3 Follow-up reminders

1. When you log a message, the lead moves to **Contacted**.
2. If they don't reply, a follow-up task appears **3 days** after your first message,
   then on **day 7**, then one **last check** 4 days later. After that the portal stops
   reminding you.
3. When you log the next message, the old reminder closes and the next one is set.
4. In the log form you can choose **Team schedule**, **Custom** (any number of days)
   or **None**.

An admin changes the schedule in **Settings → Outreach** (for example `3, 7` or
`2, 5, 10`). The tab shows the resulting reminders before you save.

### 8.4 Recording how they responded

Click **Got a reply?** on the lead page, task or outreach log and choose what happened.
The lead moves automatically:

| Outcome | Lead moves to | Follow-ups |
| --- | --- | --- |
| **Interested** | Replied | Optional reminder for the next step (default 2 days) |
| **Meeting booked** | Meeting booked | Optional reminder to prepare (default 1 day) |
| **Not now, maybe later** | Replied | Reminder to check back (default 30 days) |
| **Not interested** | Lost | Stopped. Tick **They asked us not to contact them again** if they asked you to stop. |
| **Stop: don't contact again** | Not a fit | Stopped. Logging new outreach is blocked. Tick **They asked us not to contact them again** to put the whole company on the Do-Not-Contact list. |
| **No response** | Lost | Stopped |
| **Wrong person** | Researching | Reminder to find the right contact (default 2 days) |

Good news never moves a lead backwards. For example, "Interested" on a lead already at
Proposal stays at Proposal.

### 8.5 AI drafts and message scoring

- **Outreach drafts** on the lead page writes a LinkedIn connection note (300
  characters max), LinkedIn follow-ups 1–3, a cold email with two follow-ups, a WhatsApp
  message and a call opener. Pick a tone (Friendly, Professional, Short & direct,
  Casual), edit anything, then **Copy** and **I sent this** to log it. A set of drafts
  costs about **$0.03** with Claude Sonnet.
- **Score it** / **Check & score this message** gives a 0–100 score for the business
  you're pitching: personal, relevant to their post, clear value, a clear ask, length
  for the platform, tone and compliance (an opt-out line in cold emails, no "we've been
  monitoring you"). It lists strengths and fixes and offers an improved version. About
  **$0.01** per check.
- Without an Anthropic key, or once the monthly budget is used up, drafts and scores
  come from built-in rules for free. They're labelled **Rules**.

### 8.6 Team assignment

- **Manual (default):** reps click **Claim lead**. Managers assign leads from the lead
  page or in bulk from the Leads table.
- **Round-robin:** in Supabase **Table Editor → settings → `assignment`**, set `mode` to
  `"round_robin"`. New leads then go to the active SDR with the fewest open leads.
  Add `"by_icp": {"<icp id>": ["<member id>", …]}` to give an ICP to specific reps.
- **Lock for 2h** stops teammates from working a lead while you're on it.
- Daily limits per rep (20 LinkedIn requests, 50 LinkedIn messages, 40 emails, 30
  WhatsApp, 60 calls) are shown as counters. They warn but never block. Change them in
  **settings → `daily_limits`**.

### 8.7 Test it (5 minutes)

1. **Outreach** → fill in "Add outreach you did outside the portal" with a test
   founder: name, role, a LinkedIn link, company, and the message you sent. Click
   **Save outreach**. The message says the lead was added and when the follow-up
   reminder is due.
2. Click **Open the lead**. You'll see the person under **Decision makers & people**,
   your message under **Outreach**, and **Follow-up in 3 days** at the top.
3. Click **Log follow-up 1**, choose **WhatsApp** and click **Log**. The reminder moves
   to day 7.
4. Click **Got a reply?** → **Interested** → **Save**. The lead moves to **Replied**,
   the reminder closes, and the reply appears in the timeline.
5. Open **Pipeline** and drag the card to **Meeting booked**. Open **Tasks** to see
   what's due today.

![Outreach page](docs/images/outreach.png)

---

## 9. Deploy to Vercel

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

Then follow [step 6](#6-collect-leads-automatically-phase-2) to add `ANTHROPIC_API_KEY`
and turn on automatic collection. The only other optional variables are `CRON_SECRET`,
`BOT_CONTACT_EMAIL` (shown on the public `/bot` page), `OPT_OUT_SECRET` (step 12.2) and
the Reddit keys. **Settings → AI & keys** shows which keys are set, without showing them.


### Install it as an app (phones and laptops)

Once it's deployed, everyone can install the portal like an app. It gets its own icon,
opens full screen without the browser bar, and has a tab bar at the bottom on phones.
No App Store or Play Store is needed, and updates arrive by themselves.

| Device | How |
| --- | --- |
| **Android** (Chrome, Edge, Samsung Internet) | Open the portal. Tap **Install** on the "Install Madvert Leads" card, or open the browser menu (⋮) and choose **Install app**. |
| **iPhone / iPad** (Safari or Chrome) | Open the portal and tap **Install**. The portal shows the two taps: **Share** → **Add to Home Screen**. Sign in once inside the app. |
| **Windows / Mac / Chromebook** (Chrome or Edge) | Click **Install app** at the bottom of the left menu, or the install icon at the right of the address bar. |
| **Mac Safari** | **File → Add to Dock**. |

If the network drops, the app shows a friendly "You're offline" page and reloads by
itself when you're back. Lead data is never stored on the device.

---

## 10. GitHub Actions

Every push runs the checks automatically: type checks, lint, unit tests, database
security tests, a production build, and end-to-end tests of the Live Feed, Source
health, Capture, Team, outreach pages, Analytics, exports, every Settings tab, the
Compliance center and opt-out links. See the
**Actions** tab on GitHub. **No secrets are needed for this.**

Collection is scheduled by Supabase, not GitHub (step 6.3, and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#scheduling-collectors)). The
**Run collectors now** workflow starts one extra run by hand: step 12.3 sets it up.
It needs two repository secrets (**Settings → Secrets and variables → Actions**):

| Secret | Value |
| --- | --- |
| `APP_URL` | Your Vercel address |
| `CRON_SECRET` | The same random value you set in Vercel (32 characters or more) |

---

## 11. Analytics, exports, Google Sheets and notifications (Phase 5)

![Analytics](docs/images/analytics.png)

**No database update is needed for Phase 5.** Everything below works on the tables you
already have. Each extra (Google Sheets, email, Slack, Telegram) switches on when you
add its keys in Vercel, and all of them are free.

### 11.1 Analytics

Open **Analytics** in the menu. Pick **7, 30 or 90 days**, and optionally one ICP.

| Section | What it tells you |
| --- | --- |
| Top tiles | Leads found, contacted, reply rate, meetings booked, won, and the median time to first touch, each compared with the period before |
| Leads found per day | New leads each day, by source (or **By ICP**) |
| Funnel | Found → Contacted → Replied → Meeting booked → Proposal → Won, with the share kept at each step |
| Reply rate by channel | Which platforms (email, LinkedIn, WhatsApp…) get answers |
| Lead score distribution | How many leads were hot (75+), warm (50–74) or cold |
| Time to first touch | How quickly the team sends the first message to a new lead |
| Team | Per rep: leads owned, messages, replies, reply rate, meetings, wins, speed |
| Best-performing sources | Which sources bring replies and wins, not just volume |

Each chart has a **Table** button that shows the exact numbers behind it.

### 11.2 Export (CSV, Excel, PDF)

On **Leads**, set your filters, then click **Export**:

- **Excel (.xlsx)** and **CSV**: every column (company, contact, role, business email
  and whether it is *published* or *guessed*, phone, LinkedIn link, score, stage,
  owner, last outreach, source link and more). Up to 5,000 leads.
- **PDF report**: a branded report with the Madvert Labs logo, the filters and date
  range you used, totals and a clean table. Company names link back to the portal.
  Up to 500 leads.

To export only some leads, tick them in the table and use **Export** in the dark
selection bar. Leads on the do-not-contact list are never exported. Spreadsheet
cells that start with `=`, `+`, `-` or `@` are made safe, so a lead's text can never
run as a formula.

### 11.3 Google Sheets mirror (optional, free)

The portal can keep a Google Sheet up to date with every lead (one way: portal →
sheet, every 15 minutes). It uses a **service account**, a robot Google user that can
only open the sheets you share with it.

1. Go to <https://console.cloud.google.com>, create a project (any name), then open
   **APIs & Services → Library**, search **Google Sheets API** and click **Enable**.
2. Open **IAM & Admin → Service Accounts → Create service account**. Give it a name
   such as `madvert-sheets` and click **Done** (it needs no roles).
3. Click the new account → **Keys → Add key → Create new key → JSON**. A `.json` file
   downloads. Keep it private, like a password.
4. Create a Google Sheet (or use an existing one). Click **Share**, paste the service
   account's email (it ends in `iam.gserviceaccount.com`, and is in the JSON file as
   `client_email`) and give it **Editor** access.
5. In Vercel → **Settings → Environment Variables**, add (mark them **Sensitive**):

   | Name | Value |
   | --- | --- |
   | `GOOGLE_SERVICE_ACCOUNT_JSON` | The whole contents of the downloaded JSON file (open it in a text editor, copy everything) |
   | `GOOGLE_SHEET_ID` | The sheet's address from the browser bar (the full link is fine) |
   | `GOOGLE_SHEET_TAB` | Optional. The tab to write to. Default `Leads` (created if missing) |

   Instead of the JSON you can add `GOOGLE_SERVICE_ACCOUNT_EMAIL` and
   `GOOGLE_PRIVATE_KEY` (the `private_key` value from the file).
6. Redeploy. Within 15 minutes the tab fills with your leads. To sync straight away,
   open **Settings → Notifications → Google Sheets mirror → Sync now**.

The green, amber or red dot on the **Export** button shows the sync status, with the
time of the last sync. Automatic sync runs with automatic collection (step 6.3), so it
needs `SUPABASE_SECRET_KEY`.

> **The portal overwrites its tab on every sync.** Don't type in it. For your own notes
> or formulas, use another tab and refer to this one. Sample and do-not-contact leads
> are left out.

### 11.4 Notifications: morning digest and hot-lead alerts

![Settings → Notifications](docs/images/settings-notifications.png)

Set them up in **Settings → Notifications**. There are two kinds of message:

| Message | When | What's in it |
| --- | --- | --- |
| **Morning digest** | Once a day at the hour you choose (default **08:00 Dubai time**) | Yesterday's numbers, the **top 20 hot leads** still to work, and each person's **follow-ups due today** (overdue ones flagged). By email each teammate gets *their own* follow-ups. |
| **Hot-lead alert** | Within minutes of a new lead scoring **85 or more** | The company, contact, score, why it's a lead and a link to open it. Each lead alerts only once. |

This is how the "no reply after 3 days" reminder reaches you: the follow-up tasks
from step 8.3 appear in that person's morning digest on the day they are due, as well
as on **Tasks**.

They go to any channel you set up. Set up one, two or all three:

**Email (Resend, free up to 3,000 emails a month, 100 a day)**

1. Sign up at <https://resend.com>. Open **API Keys → Create API key** (permission:
   *Sending access*) and copy it. It starts with `re_`.
2. In Vercel add `RESEND_API_KEY` (mark it **Sensitive**).
3. Until you verify a domain, Resend only delivers to **the address you signed up
   with**. To email the whole team: in Resend open **Domains → Add domain**, add the
   DNS records it shows at your domain host, wait for *Verified*, then add
   `NOTIFY_FROM_EMAIL` in Vercel, for example `Madvert Leads <alerts@madvertlabs.com>`.

Each teammate can turn their own digest and alert emails on or off under
**Settings → Notifications → My notifications**.

**Slack (free)**

1. Go to <https://api.slack.com/apps> → **Create New App → From scratch**, name it
   *Madvert Leads* and pick your workspace.
2. Open **Incoming Webhooks**, switch it **On**, click **Add New Webhook to
   Workspace**, choose the channel (for example `#leads`) and click **Allow**.
3. Copy the webhook URL (`https://hooks.slack.com/services/…`) and add it in Vercel
   as `SLACK_WEBHOOK_URL` (mark it **Sensitive**).

**Telegram (free)**

1. In Telegram, message **@BotFather**, send `/newbot` and follow the steps. Copy the
   token it gives you (it looks like `123456789:AAH…`).
2. Add the bot to your team group. In the group, send `/start@YourBotName`.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in your browser (with your
   token in place of `<TOKEN>`). Find `"chat":{"id":-100…` and copy that number,
   including the minus sign.
4. In Vercel add `TELEGRAM_BOT_TOKEN` (mark it **Sensitive**) and `TELEGRAM_CHAT_ID`.
   For a channel instead of a group, make the bot an admin of the channel and use
   `@yourchannel` as the chat id.

**Then:**

1. Add `APP_URL` in Vercel with your portal's address (for example
   `https://madvert-leads.vercel.app`), so links in messages open the right place.
   Without it the portal uses Vercel's production address.
2. Redeploy. On **Settings → Notifications** each channel now shows **Connected**.
   Click **Send test** on each one.
3. Change the time, time zone, number of leads in the digest, or the alert score
   under **Rules**, then **Save rules**. The **On** switch next to a channel mutes it
   without removing its keys.
4. **Send digest now** sends today's digest straight away, to check how it looks.

Messages are sent by automatic collection (step 6.3), which runs every few minutes.
If it isn't on, nothing is sent automatically. Demo mode never sends anything.

### 11.5 Test it (5 minutes)

1. **Analytics**: switch between 7, 30 and 90 days, click **Table** on a chart, and
   choose an ICP.
2. **Leads → Export → PDF report**. Open the file: logo, filters and leads. Tick two
   leads and export them as Excel from the selection bar.
3. **Settings → Notifications**: after adding a channel's keys, click **Send test**.
   A message arrives within seconds.
4. After setting up the sheet, click **Sync now** and open the sheet.

---

## 12. Settings and the Compliance center (Phase 6)

![Settings → ICPs](docs/images/settings-icps.png)

Phase 6 needs **no database update** and no new keys. It works as soon as Vercel
deploys it.

### 12.1 Settings, tab by tab

Open **Settings** in the left menu. Admins can change everything. Managers can change
ICPs. Sales reps (SDRs) can see the settings but not change them.

| Tab | What you can change |
| --- | --- |
| **ICPs** | Who you look for. Each ICP has a name, where they are (country codes like `AE`, `US`, `GB`, and cities), **intent phrases** (words that show they need help now: "need more patients", "recommend a marketing agency"), **industry words** (what the business is), **exclude** words (job seekers, agencies selling, spam) and a description for the AI. **Add ICP** creates a new one; the switch pauses one without losing its leads. |
| **Scoring** | How the 0–100 lead score works: the Hot and Warm thresholds, the lowest AI intent score that still becomes a lead, how fast a post loses freshness, and how much the country and the number of contact channels count. The **Preview** shows three example leads re-scored as you type, before you save. |
| **Outreach** | Follow-up days (default `3, 7`), how new leads are assigned (by hand or **round robin**, and how long a rep keeps a lead locked), **daily limits** per rep (LinkedIn requests and messages, emails, WhatsApp, calls), and your **brand voice**, which the AI uses for drafts. |
| **Notifications** | The morning digest, hot-lead alerts and the Google Sheets mirror (step 11.4). |
| **AI & keys** | The **budget meter**: AI spend this month, an estimate for the month, and spend by job (checking posts, finding contacts, drafts). Change the monthly budget, switch **rules-only mode** on (no AI costs at all), and pick the models. Below it, every key the portal can use, with **Set**, **Not set** or **Problem**, what it unlocks, what it costs, and the README step that sets it up. Key values are never shown. |

Sources and RSS feeds are switched on and off on **Source health** (step 6). A source
whose last run failed shows the error on its card and a **Retry** button.

### 12.2 Compliance center

![Compliance](docs/images/compliance.png)

Open **Compliance** in the left menu.

**Do-Not-Contact list.** Paste emails, websites or phone numbers, one per line (phone
numbers with the country code, `+971…`). A website blocks the whole company, including
its subdomains. As soon as you add an entry:

- every matching lead is **hidden**: reps never see it again, and managers see it under
  **Hidden leads**;
- new leads that match later are hidden automatically, and contact research skips them;
- the activity log of each lead hidden from here says why.

Anyone on the team can add entries. Only managers and admins can remove one, and the
leads it was hiding come back only if no other entry matches them. Shared providers
like `gmail.com` can't be blocked as a website: add the full email address instead.

**Opt-out links for cold emails.** Every cold email needs a way to opt out
(CAN-SPAM; also good practice under the UAE PDPL).

1. Type the address you're emailing under **Opt-out links**, then **Make link**.
2. **Copy line** and paste it at the end of your email, under your name and your
   business postal address.
3. When they click it, they see a page with your logo and one button,
   **Yes, stop contacting me**. One click adds them to the Do-Not-Contact list and hides
   their leads. They need no account.

Each link only works for the address it was made for, so nobody can use it to opt out
someone else. Links are signed with a key made from `SUPABASE_SECRET_KEY`, which you
already have. *Optional:* to use your own key, add `OPT_OUT_SECRET` (32+ random
characters) in Vercel **before** you start sending, and never change it: links made
with the old key stop working.

**Data requests (UAE PDPL).** When someone asks what you hold about them, or asks you to
delete it (managers and admins):

1. Search their email, website or phone number under **Data requests**.
2. You see every company, person and lead that matches, and where each detail came from
   (the original public post and the page each contact detail was found on).
3. **Copy summary for your reply** gives you a plain-text answer to paste into your email.
4. **Erase and block** deletes the person's details (name, role, email, phone, links),
   removes their name from their leads, hides those leads and adds them to the
   Do-Not-Contact list. The company and the public post stay, without the personal
   details. It can't be undone.

**Where each lead's data came from.** Every lead page has a **Data source record**
panel: the original post, when it was found, and the page each email, phone number and
decision maker came from.

**Rules reminders.** Every outreach screen (log a message, drafts, templates, outside
outreach) shows a short reminder for that platform. The Compliance page summarises the
three sets of rules, with links to the official texts:

| Rules | The short version |
| --- | --- |
| **CAN-SPAM** (email to the USA) | Honest From line and subject, say who you are, include your business postal address, a working opt-out in every email, and honour opt-outs within 10 business days (the portal does it at once). [FTC guide](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business) |
| **UAE PDPL** (Federal Decree-Law 45 of 2021) | Names, work emails and phone numbers of people are personal data. Marketing to individuals generally needs their consent, and people can object, ask what you hold and ask for deletion. Keep outreach to answering what they asked for in public, and stop at the first "no". [Official text](https://uaelegislation.gov.ae/en/legislations/1972) |
| **UAE telemarketing** (Cabinet Resolution 56 of 2024) | Marketing calls only from 9:00 am to 6:00 pm UAE time, check the TDRA Do Not Call Register first, say who you are, no pressure, and don't keep calling someone who said no. [Official text](https://uaelegislation.gov.ae/en/legislations/2519) |

> This is a summary to keep the team careful, not legal advice. Ask a UAE lawyer how
> the PDPL applies to your cold outreach, especially consent for emailing or calling
> people in the UAE.

### 12.3 Run collectors from GitHub (optional)

Supabase already runs collection every few minutes (step 6.3). This GitHub workflow
starts one extra run whenever you want, from a phone too.

1. Make a random value of 32+ characters (a password manager's generator works).
2. In Vercel, add it as `CRON_SECRET` (**Settings → Environment Variables**, tick
   **Sensitive**), then **Redeploy**.
3. On GitHub open the repository → **Settings → Secrets and variables → Actions → New
   repository secret**. Add `APP_URL` (your Vercel address) and `CRON_SECRET` (the same
   value).
4. Open **Actions → Run collectors now → Run workflow**. A green tick means it ran; new
   leads appear in the Live Feed, and the details are on Source health.

To also run it on a timer from GitHub (only if Supabase scheduling is off), remove the
`#` from the two `schedule` lines in `.github/workflows/collect.yml`.

### 12.4 Test it (5 minutes)

1. **Settings → ICPs**: open **Edit** on an ICP, add an intent phrase, **Save ICP**.
2. **Settings → Scoring**: change **Hot from** and watch the preview change, then reload
   the page to undo without saving.
3. **Settings → AI & keys**: check that every key you added in Vercel says **Set**.
4. **Compliance**: add a test address such as `test@example.com`. Make an opt-out link
   for your own email, open it in a private window and click the button. Your address
   appears on the list as "Opted out with the link in our email". Remove both entries
   with the bin icon.
5. **Data requests**: search a website from one of your leads and read where each detail
   came from (don't press Erase unless you mean it).

---

## 13. Running costs

| Service | Cost |
| --- | --- |
| Supabase Free | $0. 500 MB database, plenty for years of leads. Free projects pause after 7 days with no activity; automatic collection keeps it awake. Old rejected posts are deleted after 30 days. |
| Vercel | $0 on Hobby for testing; Pro is $20/month for commercial use (see step 9) |
| GitHub Actions | $0 |
| Email (Resend free tier) | $0: 3,000 emails a month, 100 a day. A morning digest for 5 people is about 150 a month. |
| Google Sheets API, Slack, Telegram | $0. Official, free APIs with no paid key. |
| Anthropic API | The only paid item. **AI web search** at the default setting (3 searches every 3 hours) is about **$10 a month**: $0.01 per search plus a little for tokens. **AI job board search** (3 searches every 6 hours) adds about **$5 a month**. Checking one post with Claude Haiku costs about **$0.0003–0.0006**, so 10,000 posts a month is roughly **$2–5**. Outreach drafts cost about $0.03 a set and message scores about $0.01 each (Claude Sonnet), so a few dollars a month. A monthly budget cap (default $25) and a free rules-only mode are built in (step 6.2). |
| Contact enrichment | Reading websites and DNS checks are free. Claude reading a team page costs about **$0.0003** per company. The web search fallback (only when the website or owner can't be found for free) costs about **$0.02** per company and is capped at 10 a day, so **$6 a month at most** and usually much less. All of it counts toward the monthly budget cap. |
| X (Twitter) connector | **Off.** X's API is paid. It stays off until you decide it is worth the price. |

---

## 14. Data and compliance rules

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
- **Enrichment reads only a company's own public pages** (homepage, contact, team,
  about), never LinkedIn, Facebook, Instagram, X, Upwork or job boards, and never
  people-search or data-broker sites. Decision makers are kept as a name and a
  business role taken word for word from the company's site or public press. Nothing
  else is inferred about anyone (no religion, ethnicity, nationality, age or health).
- **Do-Not-Contact list** (step 12.2): matching leads are hidden from SDRs, and
  collectors and enrichment skip them. Opt-out links add people to it with one click,
  and data requests can erase a person's details on request.
- Every change to a lead is written to an activity log that cannot be edited.
- Keys live only in environment variables and are never committed.

---

## 15. Troubleshooting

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
| Source health shows "One database update is waiting" | Run the Phase 2 SQL file (step 6.1). |
| "Automatic collection: Needs pg_cron + pg_net" | Switch both on in Supabase **Database → Extensions**, then **Turn on** again (step 6.3). |
| AI panel says "Rules only: no ANTHROPIC_API_KEY" | Add the key in Vercel and redeploy (step 6.2). |
| AI panel says the monthly budget is used up | It switches back on next month, or raise `monthly_budget_usd` (step 6.2). |
| A feed shows "robots.txt does not allow automated access" | That site asks bots to stay away, so the portal does. Remove the feed or use another one. |
| A card says **Needs setup** | That source has nothing to read yet (no feeds or subreddits) or the server lacks its key. Do what the amber note says, then switch it on. Until then it stays off instead of showing errors. Only **AI web search** needs no setup. |
| A source switched itself off | It failed 12 runs in a row, or it isn't set up yet. Read the note on its card, fix it, and switch it back on. |
| "Run now" is greyed out | The server needs `SUPABASE_SECRET_KEY` (step 2.6), and you must be a manager or admin. |
| AI web search log says "Searched without a set location" | Normal. Claude's search can't target some countries (such as the UAE) as a location, so it searches with the market named in the request instead. |
| AI web search says "There are no active ICPs to search for" | The portal adds the six starting ICPs by itself when the list is empty, so press **Run now** once more. If it still says so, every ICP is switched off: in Supabase **Table Editor → icps**, set `is_active` to true on at least one. |
| AI web search says "None of the ICPs picked…" or "share of 0" | Open **Edit** on the AI web search card and give at least one ICP a priority above Off. |
| A card stays on "Finding contacts…" | Companies are researched after new posts are processed, a few per run. Click **Run everything due** on Source health, or wait for the next automatic run. |
| A card has no email or phone after research | The company publishes none on its site, its site couldn't be found, or its `robots.txt` asks bots to stay away. Use the LinkedIn search link or the original post. |
| The email icon has an amber dot | It's a guessed address (pattern + the domain accepts mail). Prefer a published address, and verify before a cold email. |
| The wrong website was found | Correct `website` and `domain` on the company in Supabase **Table Editor → companies**. Values someone entered are never overwritten by enrichment. |
| Leads, Outreach, Tasks, Pipeline or Templates says "The outreach database update hasn't been applied yet" | Run the Phase 4 SQL file (step 8.1). |
| "They asked not to be contacted again" when logging outreach | Someone recorded **Stop: don't contact again** for this lead. That's on purpose. A manager can change the outcome by recording a new response. |
| A follow-up reminder didn't appear | Reminders are only set while the lead is **Contacted** or **Connected** and has no reply recorded, and not when **None** was chosen. Log the message again with a custom number of days if needed. |
| Drafts or scores say **Rules** | No `ANTHROPIC_API_KEY`, rules-only mode is on, or the monthly AI budget is used up (step 6.2). Rule-based drafts are free and still usable. |
| Leads you added on the Outreach page aren't in the Live Feed | On purpose: the feed is for leads the portal found. Find them in **Leads → Pitched outside the portal** or on the **Outreach** log. |
| There's no **Install app** button | The browser can't install apps (for example Firefox on a laptop), or it's already installed. On iPhone use Share → Add to Home Screen. After "Not now" on a phone, the card hides for 14 days; use the menu (☰) → **Install app**. |
| Google Sheets says "The service account can't edit this sheet" | Share the sheet with the service account's email (it ends in `iam.gserviceaccount.com`) as **Editor** (step 11.3). |
| Google Sheets says "Sheet not found" | `GOOGLE_SHEET_ID` is wrong. Paste the sheet's full address from the browser bar. |
| Google Sheets says "Turn on the Google Sheets API…" | Enable the **Google Sheets API** in that Google Cloud project, wait a minute, then **Sync now**. |
| Google won't let you create a key ("Service account key creation is disabled") | Your Google Workspace blocks keys. Create the project with a personal Google account instead, or ask your Workspace admin to allow it. |
| The sheet stopped updating | Look at the dot on **Export** or at **Settings → Notifications → Google Sheets mirror** for the error. Automatic sync needs automatic collection (step 6.3). |
| A channel says **Setup problem** | Read the red line under it: it names the variable that's wrong. Fix it in Vercel and redeploy. |
| Email test says "verify your sending domain" | Resend only sends to your own address until you verify a domain and set `NOTIFY_FROM_EMAIL` (step 11.4). |
| Telegram test says "add the bot to the chat" | The bot isn't in that group, or `TELEGRAM_CHAT_ID` is wrong. Add the bot, send `/start@YourBotName`, and read the id again from `getUpdates`. |
| No morning digest arrived | Check **Settings → Notifications → Recent activity**. It's sent once, from the chosen hour until 6 hours later, and only while automatic collection runs. Check that **Morning digest** is on, and your own **Morning digest email** switch. |
| A hot lead didn't trigger an alert | Alerts are for new leads (found in the last 2 days) at or above the alert score, at most 5 per run, and never for do-not-contact leads. Each lead alerts once. |
| Capture says "Saved, checking soon" | The post is saved and will be checked on the next automatic run. Add `SUPABASE_SECRET_KEY` to check instantly. |
| Settings fields are greyed out | Only admins change Scoring, Outreach and AI; managers and admins change ICPs. Ask an admin, or change your role on the Team page. |
| Settings → AI & keys shows **Problem** on a key | Read the line under it: it says what's wrong (for example "should start with sk-ant-"). Fix the value in Vercel and redeploy. |
| Compliance says opt-out links need a key or `APP_URL` | Add `SUPABASE_SECRET_KEY` (step 2.6) in Vercel and redeploy. On Vercel the portal knows its own address; elsewhere, also add `APP_URL` (step 11.4). |
| Someone says the opt-out link "isn't valid" | The link was cut short when copied, or `OPT_OUT_SECRET` was changed after it was sent. Add their address to the Do-Not-Contact list by hand. |
| "is shared by millions of people" when adding a website | You tried to block a provider like gmail.com, which would block everyone using it. Add their full email address instead. |
| GitHub **Run collectors now** fails with 401 | `CRON_SECRET` on GitHub must match the one in Vercel, be 32+ characters, and Vercel must be redeployed after adding it. |
| GitHub **Run collectors now** fails with 503 | The portal can't collect yet: add the Supabase keys in Vercel (step 2.6 and 6). |

---

## 16. For developers

Stack: Next.js 16 (App Router, Turbopack, Partial Prerendering), React 19,
TypeScript strict, Tailwind CSS 4, Radix UI, lucide, zod 4, Supabase (Postgres, RLS,
Auth, Realtime), Vitest and Playwright. The design is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
npm run dev          # start on http://localhost:3000
npm run check        # typecheck + lint + unit tests
npm run test:db      # migrations + seed + RLS tests on a throwaway local Postgres 15+
npm run test:e2e     # Playwright end-to-end tests (demo mode)
npm run build        # production build
npm run db:bundle    # regenerate supabase/setup.sql after editing migrations or seed
```

```
src/app/                 routes: (portal)/ feed, capture/, sources/, team/, account/, leads/, outreach/, tasks/, pipeline/, templates/, analytics/, settings/, compliance/; login/, auth/, bot/, opt-out/
src/app/api/cron/tick/   scheduled entry point: collect due sources, process the queue, sync Sheets, send notifications, enrich
src/connectors/          one file per source behind fetch() -> RawSignal[]; polite HTTP, robots.txt, host policy
src/lib/pipeline/        dedupe (URL, text hash, SimHash), keyword screen, Claude + rules classification, decide, tick
src/lib/enrich/          Phase 3: website finder, page readers, decision makers, email patterns + MX, queue, re-scoring
src/lib/outreach/        Phase 4: outreach repo (Supabase + demo), follow-up rules, lead query, assignment, AI drafts/review
src/lib/analytics/       Phase 5: analytics maths (compute.ts) and loader; src/components/analytics/ the charts
src/lib/export/          Phase 5: CSV, Excel (.xlsx) and PDF report builders; route in src/app/api/export/leads/
src/lib/sheets/          Phase 5: Google service-account auth, Sheets mirror, sync status
src/lib/notify/          Phase 5: channel config, message formats, senders (Resend, Slack, Telegram), digest + alert runner
src/lib/settings/        Settings page data; src/components/settings/ its panels
src/lib/workspace/       Phase 6: ICP, scoring, outreach-rule and AI schemas, key status, Do-Not-Contact matching, opt-out links, workspace repo (Supabase + demo)
src/lib/compliance/      Phase 6: Compliance page data; src/components/compliance/ its UI; src/app/opt-out/ the public opt-out page
src/components/lead/     lead page panels; src/components/outreach|pipeline|tasks|leads|templates/ the other Phase 4 pages
src/lib/sources/         Source health data, AI search rotation (ai-search-plan.ts); src/lib/capture/ manual capture data
src/lib/setup/           starter ICPs/sources/settings added automatically to an empty database
src/components/feed/     Live Feed UI: lead card, contact row, score badge, toolbar
src/components/sources/  Source health board and source editor; src/components/capture/ capture + bookmarklet
src/components/ui/       design-system primitives (button, badge, tooltip…)
src/lib/leads/           scoring, contact channels, formatting, feed row parsing
src/lib/feed/            feed data sources (Supabase realtime + demo), filters, alerts
src/lib/supabase/        browser / server / admin clients and session refresh
src/config/              app and AI model configuration
supabase/migrations/     SQL migrations (schema, security, automation, team, pipeline)
supabase/seed.sql        starting ICPs, sources, settings (the app adds the same from src/lib/setup/ when empty)
supabase/setup.sql       generated: migrations + seed in one paste-able file
scripts/                 fake lead generator, SQL bundler, database test runner
e2e/                     Playwright tests
```

Conventions:

- Every new table gets RLS in a migration and a test in `supabase/tests/rls.test.sql`.
- Run `npm run db:bundle` after changing SQL. A unit test fails if `setup.sql` is stale.
- Collectors, AI and the admin client are server-only. Nothing secret goes in a
  `NEXT_PUBLIC_` variable.
- A new connector: check the source's terms first, add a file in `src/connectors/`
  (zod config schema + `fetch(config, ctx)` using `ctx.http` only), register it in
  `registry.ts`, add fixtures and tests in `connectors.test.ts`, and a `sources` row in
  a migration.
