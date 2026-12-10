import "server-only";

import type { CurrentMember } from "@/lib/auth";
import type { DncEntry, DncKind } from "./dnc";
import type { IcpData, IcpRecord } from "./icps";
import type { AiSpendRow } from "./rules";

/**
 * Data for Settings and the Compliance center: ICPs, AI spend and the Do-Not-Contact list.
 * Two implementations (Supabase and demo), like OutreachRepo.
 */

export type HiddenLead = {
  id: string;
  company: string;
  person: string | null;
  score: number;
  domain: string | null;
  updatedAt: string | null;
};

export type DataLookup = {
  query: string;
  kind: DncKind;
  value: string;
  onDnc: boolean;
  companies: { id: string; name: string; domain: string | null; website: string | null; email: string | null; phone: string | null; sources: { field: string; source: string; url: string | null }[] }[];
  contacts: { id: string; name: string | null; role: string | null; email: string | null; phone: string | null; company: string | null; source: string | null; sourceUrl: string | null }[];
  leads: { id: string; company: string; person: string | null; status: string; sourceKind: string; sourceUrl: string | null; foundAt: string; hidden: boolean }[];
};

export type EraseResult = { contactsRemoved: number; leadsCleared: number; companiesCleared: number; blocked: number };

export type WorkspaceRepo = {
  readonly mode: "live" | "demo";
  listIcps(): Promise<IcpRecord[]>;
  saveIcp(data: IcpData, me: CurrentMember): Promise<IcpRecord>;
  /** AI usage this calendar month (UTC), per model and purpose. Empty for SDRs. */
  aiSpendRows(): Promise<AiSpendRow[]>;

  listDnc(): Promise<DncEntry[]>;
  /** Adds entries (duplicates are skipped) and hides every lead they match. */
  addDnc(entries: { kind: DncKind; value: string }[], reason: string | null, me: CurrentMember): Promise<{ added: number; hidden: number }>;
  /** Removes an entry (managers) and shows the leads it alone was hiding. */
  removeDnc(id: string, me: CurrentMember): Promise<{ removed: DncEntry | null; unhidden: number }>;
  hiddenLeads(me: CurrentMember): Promise<HiddenLead[]>;
  /** Everything stored about an email, domain or phone, with where it came from. */
  lookup(kind: DncKind, value: string, me: CurrentMember): Promise<DataLookup>;
  /** Deletes the personal data found by lookup and blocks it from coming back. Managers only. */
  erase(kind: DncKind, value: string, me: CurrentMember): Promise<EraseResult>;
  /** Opt-out from the link in an email (no signed-in user): blocks the email, hides its leads. */
  optOut(email: string): Promise<{ hidden: number; already: boolean }>;
};
