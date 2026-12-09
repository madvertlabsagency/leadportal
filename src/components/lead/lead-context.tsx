"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { LogOutreachDialog, type OutreachPrefill, type OutreachTarget } from "@/components/outreach/log-outreach-dialog";
import { ResponseDialog } from "@/components/outreach/response-dialog";
import type { Outcome } from "@/lib/outreach/constants";
import type { LeadDetail } from "@/lib/outreach/types";

type LeadActions = {
  detail: LeadDetail;
  openLog: (prefill?: OutreachPrefill) => void;
  openResponse: (outcome?: Outcome) => void;
};

const Ctx = createContext<LeadActions | null>(null);

export function useLead(): LeadActions {
  const value = useContext(Ctx);
  if (!value) throw new Error("useLead must be used inside <LeadProvider>");
  return value;
}

export function outreachTarget(detail: LeadDetail): OutreachTarget {
  const { lead } = detail;
  return {
    leadId: lead.id,
    title: lead.companyName ?? lead.personName ?? "this lead",
    companyName: lead.companyName,
    personName: lead.personName,
    personRole: lead.personRole,
    city: lead.city,
    summary: lead.summary,
    firstTouchAt: lead.firstTouchAt,
    outreachCount: lead.outreachCount,
    lastPlatform: lead.lastOutreachPlatform,
  };
}

/** Holds the "Log outreach" and "How did they respond?" dialogs so any panel can open them. */
export function LeadProvider({ detail, children }: { detail: LeadDetail; children: ReactNode }) {
  const [log, setLog] = useState<{ open: boolean; prefill?: OutreachPrefill }>({ open: false });
  const [response, setResponse] = useState<{ open: boolean; outcome?: Outcome }>({ open: false });
  const { lead } = detail;

  return (
    <Ctx.Provider
      value={{
        detail,
        openLog: (prefill) => setLog({ open: true, prefill }),
        openResponse: (outcome) => setResponse({ open: true, outcome }),
      }}
    >
      {children}
      <LogOutreachDialog
        open={log.open}
        onOpenChange={(open) => setLog((s) => ({ ...s, open }))}
        target={outreachTarget(detail)}
        people={detail.people}
        templates={detail.templates}
        settings={detail.settings}
        usageToday={detail.usageToday}
        aiAvailable={detail.aiAvailable}
        prefill={log.prefill}
      />
      <ResponseDialog
        open={response.open}
        onOpenChange={(open) => setResponse((s) => ({ ...s, open }))}
        target={{
          leadId: lead.id,
          title: lead.personName ?? lead.companyName ?? "this lead",
          status: lead.status,
          lastPlatform: lead.lastOutreachPlatform,
        }}
        defaultOutcome={response.outcome}
      />
    </Ctx.Provider>
  );
}
