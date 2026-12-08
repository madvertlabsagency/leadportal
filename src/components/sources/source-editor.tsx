"use client";

import { CheckCircle2, ExternalLink, FlaskConical, Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { testFeed, updateSourceConfig, type FeedTestResult } from "@/app/(portal)/sources/actions";
import { copyText, Field, inputClass, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DEFAULT_MARKET_WEIGHTS, icpShares, icpWeight, MARKET_IDS, MARKETS, type MarketId } from "@/lib/sources/ai-search-plan";
import { aiSearchMonthlyCostUsd } from "@/lib/sources/cost";
import type { SourceView } from "@/lib/sources/types";
import { cn } from "@/lib/utils";

type Feed = { url: string; label: string; icp: string };

const INTERVALS = [15, 30, 60, 120, 180, 240, 360, 720, 1440];
const intervalLabel = (m: number) => (m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m < 1440 ? `${m / 60} hours` : "Once a day");

/** Phrases worth turning into Google Alerts, per starter ICP (copy → google.com/alerts). */
export const ALERT_SUGGESTIONS: Record<string, string[]> = {
  "real-estate": [
    '"real estate" Dubai "leads" "agency"',
    '"brokerage" Dubai "hiring" "performance marketing"',
    '"estate agents" "need more" "valuations" OR "instructions"',
  ],
  "interior-design": [
    '"interior design" Dubai "marketing agency"',
    '"fit-out" Dubai "hiring" "digital marketing"',
  ],
  solar: [
    '"solar" "need more leads"',
    '"solar installer" "hiring" "media buyer"',
    '"solar leads" "too expensive" OR "bad leads"',
  ],
  "hvac-home-services": ['"hvac" "need more calls" OR "slow season"', '"hvac company" "marketing agency"'],
  "ecommerce-dtc": ['"shopify" "cac" "too high" "agency"'],
};

/** Choices for an ICP's or a market's share; the current value is added if it isn't one of them. */
const WEIGHT_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100];
const weightLabel = (w: number) => (w === 0 ? "Off" : String(w));

function initialIcpWeights(config: Record<string, unknown>, icps: { slug: string }[]): Record<string, number> {
  const saved = (config.icp_weights && typeof config.icp_weights === "object" ? config.icp_weights : {}) as Record<string, unknown>;
  // Older settings limited the search with a list of ICPs instead of weights.
  const only = Array.isArray(config.icps) ? (config.icps as string[]) : [];
  return Object.fromEntries(
    icps.map((icp) => {
      const value = Number(saved[icp.slug]);
      if (Number.isFinite(value)) return [icp.slug, value];
      return [icp.slug, only.length && !only.includes(icp.slug) ? 0 : icpWeight(icp.slug, undefined)];
    }),
  );
}

function initialMarketWeights(config: Record<string, unknown>): Record<MarketId, number> {
  const saved = (config.market_weights && typeof config.market_weights === "object" ? config.market_weights : {}) as Record<string, unknown>;
  return Object.fromEntries(
    MARKET_IDS.map((id) => {
      const value = Number(saved[id]);
      return [id, Number.isFinite(value) ? value : DEFAULT_MARKET_WEIGHTS[id]];
    }),
  ) as Record<MarketId, number>;
}

function WeightSelect({ id, value, onChange, label }: { id: string; value: number; onChange: (v: number) => void; label: string }) {
  const options = WEIGHT_OPTIONS.includes(value) ? WEIGHT_OPTIONS : [...WEIGHT_OPTIONS, value].sort((a, b) => a - b);
  return (
    <select id={id} aria-label={label} className={cn(inputClass, "h-9 w-24")} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {options.map((w) => (
        <option key={w} value={w}>
          {weightLabel(w)}
        </option>
      ))}
    </select>
  );
}

function toFeeds(config: Record<string, unknown>): Feed[] {
  const raw = Array.isArray(config.feeds) ? config.feeds : [];
  return raw.map((f) => {
    const o = (f ?? {}) as Record<string, unknown>;
    return { url: String(o.url ?? ""), label: String(o.label ?? ""), icp: String(o.icp ?? "") };
  });
}

function FeedRow({
  feed,
  index,
  icps,
  onChange,
  onRemove,
  googleOnly,
}: {
  feed: Feed;
  index: number;
  icps: { slug: string; name: string }[];
  onChange: (feed: Feed) => void;
  onRemove: () => void;
  googleOnly: boolean;
}) {
  const [result, setResult] = useState<FeedTestResult | null>(null);
  const [testing, startTest] = useTransition();
  return (
    <li className="space-y-2 rounded-[14px] bg-muted/40 p-3 ring-1 ring-border" data-testid="feed-row">
      <div className="flex gap-2">
        <TextInput
          aria-label={`Feed ${index + 1} address`}
          placeholder={googleOnly ? "https://www.google.com/alerts/feeds/…" : "https://example.com/feed.xml"}
          value={feed.url}
          onChange={(e) => {
            setResult(null);
            onChange({ ...feed, url: e.target.value.trim() });
          }}
          inputMode="url"
        />
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove feed ${index + 1}`} onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <TextInput
          aria-label={`Feed ${index + 1} label`}
          placeholder="Label (optional)"
          maxLength={80}
          value={feed.label}
          onChange={(e) => onChange({ ...feed, label: e.target.value })}
        />
        <select
          aria-label={`Feed ${index + 1} ICP`}
          className={inputClass}
          value={feed.icp}
          onChange={(e) => onChange({ ...feed, icp: e.target.value })}
        >
          <option value="">Any ICP (AI decides)</option>
          {icps.map((i) => (
            <option key={i.slug} value={i.slug}>
              {i.name}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="secondary"
          disabled={!feed.url || testing}
          onClick={() =>
            startTest(async () => {
              setResult(await testFeed({ url: feed.url }));
            })
          }
        >
          {testing ? <Loader2 className="animate-spin" /> : <FlaskConical />}
          Test
        </Button>
      </div>
      {result ? (
        result.ok ? (
          <p className="flex items-start gap-1.5 text-[12.5px] text-success">
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {result.title ? `“${result.title}” — ` : ""}
              {result.items} items ({result.recent} from the last 2 weeks)
              {result.sample.length ? `. Latest: ${result.sample[0]}` : ""}
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-1.5 text-[12.5px] text-hot" role="alert">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            {result.error}
          </p>
        )
      ) : null}
    </li>
  );
}

export function SourceEditor({
  source,
  icps,
  onDone,
}: {
  source: SourceView;
  icps: { slug: string; name: string }[];
  onDone: () => void;
}) {
  const [every, setEvery] = useState(source.runEveryMinutes);
  const [feeds, setFeeds] = useState<Feed[]>(() => toFeeds(source.config));
  const [subreddits, setSubreddits] = useState(() =>
    (Array.isArray(source.config.subreddits) ? (source.config.subreddits as string[]) : []).join(", "),
  );
  const [hiringOnly, setHiringOnly] = useState(source.config.forhire_hiring_only !== false);
  const [searches, setSearches] = useState(Number(source.config.searches_per_run ?? 3) || 3);
  const [lookback, setLookback] = useState(Number(source.config.lookback_days ?? 7) || 7);
  const [icpWeights, setIcpWeights] = useState(() => initialIcpWeights(source.config, icps));
  const [marketWeights, setMarketWeights] = useState(() => initialMarketWeights(source.config));
  const shares = icpShares(icps, icpWeights);
  const [focus, setFocus] = useState(typeof source.config.focus === "string" ? source.config.focus : "");
  const [extraSites, setExtraSites] = useState(() =>
    (Array.isArray(source.config.extra_sites) ? (source.config.extra_sites as string[]) : []).join(", "),
  );
  const isAiSearch = source.usesAi;
  const isJobs = source.kind === "ai_jobs";
  const intervals = isAiSearch ? INTERVALS.filter((m) => m >= 60) : INTERVALS;
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const isFeeds = source.kind === "rss" || source.kind === "google_alerts";
  const googleOnly = source.kind === "google_alerts";

  function save() {
    let config: Record<string, unknown> = {};
    if (isFeeds) {
      const cleaned = feeds
        .filter((f) => f.url.trim())
        .map((f) => ({ url: f.url.trim(), ...(f.label.trim() ? { label: f.label.trim() } : {}), ...(f.icp ? { icp: f.icp } : {}) }));
      config = { feeds: cleaned };
    } else if (source.kind === "reddit") {
      config = {
        subreddits: subreddits
          .split(/[\s,]+/)
          .map((s) => s.replace(/^\/?r\//i, "").trim())
          .filter(Boolean),
        forhire_hiring_only: hiringOnly,
      };
    } else if (isAiSearch) {
      config = {
        searches_per_run: searches,
        lookback_days: lookback,
        icps: [],
        icp_weights: icpWeights,
        market_weights: marketWeights,
        focus: focus.trim(),
        ...(isJobs
          ? {
              extra_sites: extraSites
                .split(/[\s,]+/)
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      };
    }
    setError(null);
    startSave(async () => {
      const result = await updateSourceConfig({ id: source.id, runEveryMinutes: every, config });
      if (result.ok) {
        toast.success(result.message);
        onDone();
      } else setError(result.error);
    });
  }

  return (
    <form
      className="space-y-5"
      data-testid="source-editor"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {googleOnly ? (
        <div className="space-y-2 rounded-[14px] bg-brand/5 p-3.5 text-[13px] ring-1 ring-brand/15">
          <p className="font-medium">How to add a Google Alert</p>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>
              Open{" "}
              <a className="text-brand underline-offset-2 hover:underline" href="https://www.google.com/alerts" target="_blank" rel="noreferrer">
                google.com/alerts <ExternalLink className="inline size-3" />
              </a>{" "}
              and type a phrase (ideas below).
            </li>
            <li>Show options → How often: “As-it-happens”, Deliver to: <b>RSS feed</b> → Create Alert.</li>
            <li>Right-click the orange RSS icon next to the alert → Copy link, and paste it here.</li>
          </ol>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {Object.entries(ALERT_SUGGESTIONS).flatMap(([slug, phrases]) =>
              phrases.slice(0, 2).map((p) => (
                <button
                  key={`${slug}-${p}`}
                  type="button"
                  onClick={() => copyText(p, "Alert phrase copied")}
                  className="rounded-full bg-white px-2.5 py-1 font-mono text-[11.5px] ring-1 ring-border transition hover:ring-brand/40"
                >
                  {p}
                </button>
              )),
            )}
          </div>
        </div>
      ) : null}

      {isFeeds ? (
        <div className="space-y-2">
          <p className="text-[13px] font-medium">{googleOnly ? "Alert feeds" : "Feeds"}</p>
          {feeds.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No feeds yet. Add one below.</p>
          ) : null}
          <ul className="space-y-2">
            {feeds.map((feed, i) => (
              <FeedRow
                key={i}
                feed={feed}
                index={i}
                icps={icps}
                googleOnly={googleOnly}
                onChange={(f) => setFeeds((all) => all.map((x, j) => (j === i ? f : x)))}
                onRemove={() => setFeeds((all) => all.filter((_, j) => j !== i))}
              />
            ))}
          </ul>
          <Button type="button" variant="secondary" size="sm" onClick={() => setFeeds((all) => [...all, { url: "", label: "", icp: "" }])}>
            <Plus /> Add feed
          </Button>
        </div>
      ) : null}

      {source.kind === "reddit" ? (
        <div className="space-y-4">
          <Field label="Subreddits" htmlFor="subreddits" hint="Comma-separated, without r/. Example: solar, smallbusiness, realtors, dubai">
            <TextInput id="subreddits" value={subreddits} onChange={(e) => setSubreddits(e.target.value)} />
          </Field>
          <label className="flex items-center justify-between gap-3 text-[13px]">
            <span>
              <span className="font-medium">r/forhire: only [Hiring] posts</span>
              <span className="block text-muted-foreground">Skip people offering their services.</span>
            </span>
            <Switch checked={hiringOnly} onCheckedChange={setHiringOnly} aria-label="Only hiring posts in r/forhire" />
          </label>
        </div>
      ) : null}

      {isAiSearch ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Searches per run" htmlFor="ai-searches" hint="Each search costs $0.01.">
              <select id="ai-searches" className={inputClass} value={searches} onChange={(e) => setSearches(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "search" : "searches"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Only posts from the last" htmlFor="ai-lookback">
              <select id="ai-lookback" className={inputClass} value={lookback} onChange={(e) => setLookback(Number(e.target.value))}>
                {[3, 7, 14, 30].map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <fieldset className="space-y-2" data-testid="ai-icp-weights">
            <legend className="text-[13px] font-medium">ICP priorities</legend>
            <p className="text-[12.5px] text-subtle-foreground">
              Each run searches one ICP. Higher number = more of the runs. Off = never searched.
            </p>
            {icps.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No active ICPs yet. They appear here after the next run.</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl ring-1 ring-border">
                {icps.map((icp) => (
                  <li key={icp.slug} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                    <label htmlFor={`w-${icp.slug}`} className="min-w-0 flex-1 truncate">
                      {icp.name}
                    </label>
                    <span className="w-12 text-right tabular-nums text-subtle-foreground">{Math.round((shares.get(icp.slug) ?? 0) * 100)}%</span>
                    <WeightSelect
                      id={`w-${icp.slug}`}
                      label={`${icp.name} priority`}
                      value={icpWeights[icp.slug] ?? 0}
                      onChange={(v) => setIcpWeights((all) => ({ ...all, [icp.slug]: v }))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <fieldset className="space-y-2" data-testid="ai-market-weights">
            <legend className="text-[13px] font-medium">Market split</legend>
            <p className="text-[12.5px] text-subtle-foreground">
              How each ICP&apos;s runs are shared between its markets (only markets in that ICP&apos;s countries are searched).
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              {(["gcc", "us", "uk"] as const).map((id) => (
                <label key={id} htmlFor={`m-${id}`} className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] ring-1 ring-border">
                  <span>{MARKETS[id].label}</span>
                  <WeightSelect
                    id={`m-${id}`}
                    label={`${MARKETS[id].label} share`}
                    value={marketWeights[id]}
                    onChange={(v) => setMarketWeights((all) => ({ ...all, [id]: v }))}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          {isJobs ? (
            <Field
              label="More job sites (optional)"
              htmlFor="ai-extra-sites"
              hint="Comma-separated, e.g. dubizzle.com, jobs.example.ae. Indeed, Bayt, GulfTalent, Naukrigulf, Reed, Totaljobs, ZipRecruiter, Glassdoor and company careers pages are already included."
            >
              <TextInput id="ai-extra-sites" value={extraSites} onChange={(e) => setExtraSites(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Extra direction (optional)" htmlFor="ai-focus" hint="For example: focus on Texas and Florida, or skip franchises.">
            <TextInput id="ai-focus" value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={300} />
          </Field>
        </div>
      ) : null}

      <Field label="Check every" htmlFor="every">
        <select id="every" className={cn(inputClass, "sm:w-56")} value={every} onChange={(e) => setEvery(Number(e.target.value))}>
          {intervals.map((m) => (
            <option key={m} value={m}>
              {intervalLabel(m)}
            </option>
          ))}
        </select>
      </Field>

      {isAiSearch ? (
        <p className="rounded-xl bg-muted/50 p-3 text-[12.5px] text-muted-foreground" data-testid="ai-search-cost">
          Estimated cost: about <b className="text-foreground">${aiSearchMonthlyCostUsd(searches, every).toFixed(0)} a month</b> at this setting,
          plus about $0.0005 per post the AI then checks. It always stops at your monthly AI budget.
        </p>
      ) : null}

      {error ? (
        <p className="text-[13px] text-hot" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          Save
        </Button>
      </div>
    </form>
  );
}
