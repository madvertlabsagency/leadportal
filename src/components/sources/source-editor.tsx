"use client";

import { CheckCircle2, ExternalLink, FlaskConical, Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { testFeed, updateSourceConfig, type FeedTestResult } from "@/app/(portal)/sources/actions";
import { copyText, Field, inputClass, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { aiSearchMonthlyCostUsd } from "@/lib/sources/cost";
import type { SourceView } from "@/lib/sources/types";
import { cn } from "@/lib/utils";

type Feed = { url: string; label: string; icp: string };

const INTERVALS = [15, 30, 60, 120, 180, 240, 360, 720, 1440];
const intervalLabel = (m: number) => (m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m < 1440 ? `${m / 60} hours` : "Once a day");

/** Phrases worth turning into Google Alerts, per ICP (copy → google.com/alerts). */
export const ALERT_SUGGESTIONS: Record<string, string[]> = {
  "solar-usa": [
    '"solar" "need more leads"',
    '"solar company" "marketing agency"',
    '"solar installer" "hiring" "media buyer"',
    '"solar leads" "too expensive" OR "bad leads"',
  ],
  "interior-design-uae": [
    '"interior design" Dubai "marketing agency"',
    '"fit-out" Dubai "hiring" "digital marketing"',
    '"interior design" UAE "need more clients"',
  ],
  "real-estate-uae": [
    '"real estate" Dubai "leads" "agency"',
    '"brokerage" Dubai "hiring" "performance marketing"',
    '"off-plan" "leads" Dubai "facebook ads"',
  ],
};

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
  const [searchIcps, setSearchIcps] = useState<string[]>(() =>
    Array.isArray(source.config.icps) ? (source.config.icps as string[]) : [],
  );
  const [focus, setFocus] = useState(typeof source.config.focus === "string" ? source.config.focus : "");
  const isAiSearch = source.kind === "ai_search";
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
      config = { searches_per_run: searches, lookback_days: lookback, icps: searchIcps, focus: focus.trim() };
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
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium">ICPs to search for</legend>
            <p className="text-[12.5px] text-subtle-foreground">Each run covers one ICP, taking turns. None ticked = all of them.</p>
            <div className="flex flex-wrap gap-2">
              {icps.map((icp) => {
                const on = searchIcps.includes(icp.slug);
                return (
                  <button
                    key={icp.slug}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSearchIcps((all) => (on ? all.filter((s) => s !== icp.slug) : [...all, icp.slug]))}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-[13px] ring-1 transition",
                      on ? "bg-brand/10 text-brand ring-brand/30" : "bg-white text-muted-foreground ring-border hover:ring-brand/30",
                    )}
                  >
                    {icp.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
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
