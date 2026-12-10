"use client";

import { BellRing, CheckCircle2, CircleAlert, CircleDashed, Hash, Mail, Send, Sheet, Sun, User, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { saveMyNotificationPrefs, saveNotificationRules, sendDigestNow, sendTestNotification, type NotificationRulesInput } from "@/app/(portal)/settings/actions";
import { inputClass } from "@/components/forms/fields";
import { SheetsStatusPanel } from "@/components/leads/sheets-status";
import { Panel, Select } from "@/components/outreach/controls";
import { useAction } from "@/components/outreach/use-action";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useNow } from "@/lib/feed/use-now";
import { timeAgo } from "@/lib/leads/format";
import type { NotifyChannel } from "@/lib/notify/config";
import type { ChannelStatus, NotificationsPageData } from "@/lib/settings/load";
import { cn } from "@/lib/utils";

const CHANNEL_ICON: Record<NotifyChannel, ReactNode> = { email: <Mail />, slack: <Hash />, telegram: <Send /> };
const CHANNEL_HELP: Record<NotifyChannel, string> = {
  email: "Free Resend account: 3,000 emails a month. Verify your domain to send from your own address.",
  slack: "Create an incoming webhook for the channel you want (Slack → Apps → Incoming Webhooks).",
  telegram: "Create a bot with @BotFather, add it to your group, then add its token and the group's chat id.",
};
const TIME_ZONES = ["Asia/Dubai", "Asia/Riyadh", "Asia/Karachi", "Asia/Kolkata", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];

function Pill({ tone, children }: { tone: "ok" | "off" | "warn" | "muted"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset",
        tone === "ok" && "bg-success/10 text-success ring-success/20",
        tone === "warn" && "bg-hot/10 text-hot ring-hot/20",
        tone === "muted" && "bg-warm/10 text-[#92400e] ring-warm/25",
        tone === "off" && "bg-muted text-muted-foreground ring-border",
      )}
    >
      {children}
    </span>
  );
}

function ChannelRow({
  status,
  muted,
  onMute,
  canEdit,
  canTest,
  demo,
}: {
  status: ChannelStatus;
  muted: boolean;
  onMute: (muted: boolean) => void;
  canEdit: boolean;
  canTest: boolean;
  demo: boolean;
}) {
  const [pending, run] = useAction();
  const state = status.problem ? "problem" : !status.configured ? "off" : muted ? "muted" : "on";
  return (
    <li className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-start" data-testid={`channel-${status.channel}`} data-state={state}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand [&_svg]:size-4">{CHANNEL_ICON[status.channel]}</span>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
          {status.label}
          {state === "on" ? (
            <Pill tone="ok">
              <CheckCircle2 className="size-3" aria-hidden /> Connected
            </Pill>
          ) : state === "muted" ? (
            <Pill tone="muted">Muted</Pill>
          ) : state === "problem" ? (
            <Pill tone="warn">
              <CircleAlert className="size-3" aria-hidden /> Setup problem
            </Pill>
          ) : (
            <Pill tone="off">
              <CircleDashed className="size-3" aria-hidden /> Not set up
            </Pill>
          )}
        </p>
        {status.problem ? <p className="text-[12.5px] text-hot">{status.problem}</p> : null}
        {status.configured && status.target ? <p className="text-[12.5px] break-words text-muted-foreground">{status.target}</p> : null}
        {!status.configured ? (
          <p className="text-[12.5px] text-muted-foreground">
            {CHANNEL_HELP[status.channel]} Then add{" "}
            {status.envVars.map((v, i) => (
              <span key={v}>
                {i ? " and " : ""}
                <code className="rounded bg-muted px-1 py-0.5 text-[11.5px]">{v}</code>
              </span>
            ))}{" "}
            in Vercel → Settings → Environment Variables, and redeploy.
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-3 sm:pt-0.5">
        {status.configured ? (
          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Switch checked={!muted} onCheckedChange={(on) => onMute(!on)} disabled={!canEdit} aria-label={`Send to ${status.label}`} />
            On
          </label>
        ) : null}
        {canTest ? (
          <Button size="sm" variant="secondary" disabled={pending || (!status.configured && !demo)} onClick={() => run(() => sendTestNotification(status.channel))}>
            Send test
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function ResultLine({ label, at, result, now }: { label: string; at: string | null | undefined; result: Record<string, string> | null | undefined; now: number }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[13px] font-medium">
        {label}: <span className="font-normal text-muted-foreground">{at ? timeAgo(at, new Date(now)) : "never"}</span>
      </p>
      {result && Object.keys(result).length ? (
        <ul className="space-y-0.5 text-[12px] text-muted-foreground">
          {Object.entries(result).map(([channel, value]) => (
            <li key={channel} className={cn(!value.startsWith("sent") && "text-hot")}>
              <span className="capitalize">{channel}</span>: {value}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function NotificationsPanel({ data }: { data: NotificationsPageData }) {
  const now = useNow(data.renderedAt);
  const isAdmin = data.me.role === "admin";
  const canTest = data.me.role !== "sdr";
  const demo = data.mode === "demo";
  const [rules, setRules] = useState<NotificationRulesInput>(() => ({
    digest_enabled: data.settings.digest_enabled,
    digest_hour_local: data.settings.digest_hour_local,
    digest_timezone: data.settings.digest_timezone,
    digest_top_n: data.settings.digest_top_n,
    alerts_enabled: data.settings.alerts_enabled,
    instant_alert_min_score: data.settings.instant_alert_min_score,
    muted: { email: Boolean(data.settings.muted.email), slack: Boolean(data.settings.muted.slack), telegram: Boolean(data.settings.muted.telegram) },
  }));
  const [prefs, setPrefs] = useState(data.myPrefs);
  const [saving, runSave] = useAction();
  const [sending, runDigest] = useAction();
  const [, runPrefs] = useAction();
  const zones = TIME_ZONES.includes(rules.digest_timezone) ? TIME_ZONES : [rules.digest_timezone, ...TIME_ZONES];
  const anyChannel = data.channels.some((c) => c.configured && !rules.muted[c.channel]);

  function setPref(key: keyof typeof prefs, value: boolean) {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    runPrefs(() => saveMyNotificationPrefs(next), { quiet: true });
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" data-testid="notifications-settings">
      <div className="min-w-0 space-y-5">
        {demo ? (
          <p className="rounded-2xl bg-brand/[0.06] px-4 py-3 text-[13px] text-brand ring-1 ring-brand/15">Demo mode never sends anything. In your live portal these settings send real messages.</p>
        ) : !anyChannel ? (
          <p className="rounded-2xl bg-warm/10 px-4 py-3 text-[13px] text-[#92400e] ring-1 ring-warm/25">
            No channel is on yet, so nothing is sent. Set up email, Slack or Telegram below (each is free).
          </p>
        ) : null}

        <Panel title="Where messages go" icon={<BellRing />} description="Each channel turns on when its keys are added in Vercel. Keys are never stored in the database.">
          <ul className="divide-y divide-border/80">
            {data.channels.map((c) => (
              <ChannelRow
                key={c.channel}
                status={c}
                muted={rules.muted[c.channel]}
                onMute={(muted) => setRules((r) => ({ ...r, muted: { ...r.muted, [c.channel]: muted } }))}
                canEdit={isAdmin}
                canTest={canTest}
                demo={demo}
              />
            ))}
          </ul>
        </Panel>

        <Panel
          title="Rules"
          icon={<Zap />}
          description={isAdmin ? "What gets sent, and when." : "Only admins can change these."}
          actions={
            isAdmin ? (
              <Button size="sm" variant="primary" disabled={saving} onClick={() => runSave(() => saveNotificationRules(rules))} data-testid="save-rules">
                Save rules
              </Button>
            ) : null
          }
        >
          <div className="space-y-5">
            <fieldset disabled={!isAdmin} className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-border/80">
              <legend className="sr-only">Morning digest</legend>
              <div className="flex items-start gap-3">
                <Sun className="mt-0.5 size-4 shrink-0 text-warm" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold">Morning digest</p>
                  <p className="text-[12.5px] text-muted-foreground">Yesterday&apos;s numbers, the top hot leads to work, and each person&apos;s follow-ups due today.</p>
                </div>
                <Switch checked={rules.digest_enabled} onCheckedChange={(v) => setRules((r) => ({ ...r, digest_enabled: v }))} aria-label="Send the morning digest" />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-[12.5px] font-medium">
                  Send at
                  <Select value={rules.digest_hour_local} onChange={(e) => setRules((r) => ({ ...r, digest_hour_local: Number(e.target.value) }))} aria-label="Digest hour">
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}:00
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="space-y-1 text-[12.5px] font-medium">
                  Time zone
                  <Select value={rules.digest_timezone} onChange={(e) => setRules((r) => ({ ...r, digest_timezone: e.target.value }))} aria-label="Time zone">
                    {zones.map((z) => (
                      <option key={z} value={z}>
                        {z.replace("_", " ")}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="space-y-1 text-[12.5px] font-medium">
                  Hot leads listed
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={rules.digest_top_n}
                    onChange={(e) => setRules((r) => ({ ...r, digest_top_n: Number(e.target.value) }))}
                    className={inputClass}
                    aria-label="Hot leads in the digest"
                  />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={!isAdmin} className="space-y-3 rounded-2xl bg-white/70 p-4 ring-1 ring-border/80">
              <legend className="sr-only">Instant alerts</legend>
              <div className="flex items-start gap-3">
                <Zap className="mt-0.5 size-4 shrink-0 text-hot" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold">Instant hot-lead alerts</p>
                  <p className="text-[12.5px] text-muted-foreground">Within minutes of a new lead scoring this high. Each lead alerts once.</p>
                </div>
                <Switch checked={rules.alerts_enabled} onCheckedChange={(v) => setRules((r) => ({ ...r, alerts_enabled: v }))} aria-label="Send instant alerts" />
              </div>
              <label className="flex flex-wrap items-center gap-2 text-[13px]">
                Alert when a new lead scores at least
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={rules.instant_alert_min_score}
                  onChange={(e) => setRules((r) => ({ ...r, instant_alert_min_score: Number(e.target.value) }))}
                  className={cn(inputClass, "h-9 w-20")}
                  aria-label="Alert score"
                />
              </label>
            </fieldset>
            <p className="text-[12px] text-subtle-foreground">Follow-up reminders: each person&apos;s follow-ups due today (and overdue ones) are in their morning digest email, and in Tasks.</p>
          </div>
        </Panel>
      </div>

      <div className="min-w-0 space-y-5">
        <Panel title="My notifications" icon={<User />} description={`Emails go to ${data.me.email}.`}>
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              <span>
                Morning digest email
                <span className="block text-[12px] text-muted-foreground">Includes your follow-ups due today.</span>
              </span>
              <Switch checked={prefs.digestEmail} onCheckedChange={(v) => setPref("digestEmail", v)} aria-label="Morning digest email" />
            </label>
            <label className="flex items-center justify-between gap-3 text-[13.5px]">
              <span>
                Hot-lead alert emails
                <span className="block text-[12px] text-muted-foreground">Slack and Telegram alerts go to the team chat.</span>
              </span>
              <Switch checked={prefs.hotAlertEmail} onCheckedChange={(v) => setPref("hotAlertEmail", v)} aria-label="Hot-lead alert emails" />
            </label>
          </div>
        </Panel>

        <Panel
          title="Recent activity"
          icon={<CheckCircle2 />}
          actions={
            isAdmin ? (
              <Button size="sm" variant="secondary" disabled={sending} onClick={() => runDigest(() => sendDigestNow())}>
                Send digest now
              </Button>
            ) : null
          }
        >
          <div className="space-y-3">
            <ResultLine label="Last digest" at={data.state.last_digest_at} result={data.state.last_digest_result} now={now} />
            <ResultLine label="Last hot-lead alert" at={data.state.last_alert_at} result={data.state.last_alert_result} now={now} />
            {data.state.last_error ? <p className="rounded-xl bg-hot/[0.06] px-3 py-2 text-[12px] text-hot ring-1 ring-hot/15">Last problem: {data.state.last_error}</p> : null}
          </div>
        </Panel>

        <Panel title="Google Sheets mirror" icon={<Sheet />}>
          <SheetsStatusPanel status={data.sheets} now={now} canSync={data.me.role !== "sdr"} />
        </Panel>
      </div>
    </div>
  );
}
