-- =====================================================================
-- Seed data: starting ICPs, source connectors and default settings.
-- Safe to run more than once (upserts). Everything here is editable
-- later from Settings in the portal.
-- =====================================================================

-- ---------------------------------------------------------------------
-- ICPs
-- ---------------------------------------------------------------------
insert into public.icps
  (slug, name, geography, countries, cities, industry_keywords, intent_keywords, negative_keywords, description, color, sort_order)
values
(
  'solar-usa',
  'Solar — USA',
  'USA',
  '{US}',
  '{}',
  array['solar', 'solar installer', 'solar installation', 'solar company', 'solar epc', 'residential solar',
        'commercial solar', 'photovoltaic', 'pv installer', 'solar sales', 'solar panels', 'battery storage'],
  array['need solar leads', 'solar leads', 'solar appointments', 'facebook ads for solar', 'meta ads for solar',
        'solar marketing agency', 'lead generation for solar', 'media buyer', 'meta ads manager',
        'paid social manager', 'lead generation specialist', 'cost per lead', 'leads are too expensive',
        'bad leads', 'shared leads', 'exclusive solar leads', 'appointment setting', 'recommend an agency'],
  array['hire me', 'open to work', 'looking for work', 'for hire', 'i am a freelancer', 'my services',
        'we offer', 'our agency', 'dm me for leads', 'selling leads', 'should i go solar',
        'quote for my house', 'my roof', 'diy solar', 'homeowner'],
  'Solar installers, EPCs and solar sales companies in the USA who need more homeowner/commercial leads.',
  '#e8a400',
  1
),
(
  'interior-design-uae',
  'Interior Design — UAE',
  'Dubai / UAE',
  '{AE}',
  array['Dubai', 'Abu Dhabi', 'Sharjah'],
  array['interior design', 'interior designer', 'interior design firm', 'fit-out', 'fitout', 'fit out',
        'joinery', 'design studio', 'villa renovation', 'office fit out', 'turnkey interiors'],
  array['need clients', 'more clients for interior design', 'get more projects', 'marketing for interior design',
        'instagram ads', 'facebook ads', 'meta ads', 'lead generation', 'agency recommendation',
        'recommend a marketing agency', 'hiring digital marketing', 'performance marketer',
        'social media marketing manager'],
  array['looking for an interior designer', 'need an interior designer for my', 'hire me', 'open to work',
        'internship', 'student', 'portfolio review', 'we offer', 'our agency', 'freelance designer available'],
  'Interior design and fit-out firms in Dubai / UAE that want more project enquiries.',
  '#8b5cf6',
  2
),
(
  'real-estate-uae',
  'Real Estate — UAE',
  'Dubai / UAE',
  '{AE}',
  array['Dubai', 'Abu Dhabi', 'Sharjah', 'Ras Al Khaimah'],
  array['real estate', 'brokerage', 'broker', 'property', 'off-plan', 'off plan', 'developer', 'realtor',
        'rera', 'real estate agent', 'property management'],
  array['need real estate leads', 'real estate leads dubai', 'buyer leads', 'off-plan leads',
        'meta ads for off-plan', 'facebook ads real estate', 'lead generation real estate',
        'portal leads too expensive', 'property finder leads', 'bayut leads', 'hiring performance marketer',
        'digital marketing manager real estate'],
  array['looking to buy', 'looking to rent', 'apartment for rent', 'tenant', 'golden visa', 'hire me',
        'open to work', 'we offer', 'our agency', 'job seeker'],
  'Real estate brokerages, agents and developers in Dubai / UAE that need buyer and investor leads.',
  '#0ea5a4',
  3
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
)
on conflict (key) do nothing;
