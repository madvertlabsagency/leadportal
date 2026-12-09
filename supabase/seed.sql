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
