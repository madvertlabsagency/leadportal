import {
  BarChart3,
  BookmarkPlus,
  KanbanSquare,
  ListChecks,
  MessagesSquare,
  Radio,
  Send,
  Settings,
  ShieldCheck,
  Table2,
  Activity,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { label: string; href: string; icon: LucideIcon; soon?: string };

export const NAV_MAIN: NavItem[] = [
  { label: "Live Feed", href: "/", icon: Radio },
  { label: "Capture", href: "/capture", icon: BookmarkPlus },
  { label: "Leads", href: "/leads", icon: Table2 },
  { label: "Outreach", href: "/outreach", icon: Send },
  { label: "Tasks", href: "/tasks", icon: ListChecks },
  { label: "Pipeline", href: "/pipeline", icon: KanbanSquare },
  { label: "Templates", href: "/templates", icon: MessagesSquare },
  { label: "Analytics", href: "/analytics", icon: BarChart3, soon: "Phase 5" },
];

export const NAV_WORKSPACE: NavItem[] = [
  { label: "Team", href: "/team", icon: Users },
  { label: "Source health", href: "/sources", icon: Activity },
  { label: "Compliance", href: "/compliance", icon: ShieldCheck, soon: "Phase 6" },
  { label: "Settings", href: "/settings", icon: Settings, soon: "Phase 6" },
];
