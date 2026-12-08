import {
  BarChart3,
  BookmarkPlus,
  KanbanSquare,
  ListChecks,
  Radio,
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
  { label: "Leads", href: "/leads", icon: Table2, soon: "Phase 4" },
  { label: "Pipeline", href: "/pipeline", icon: KanbanSquare, soon: "Phase 4" },
  { label: "Tasks", href: "/tasks", icon: ListChecks, soon: "Phase 4" },
  { label: "Analytics", href: "/analytics", icon: BarChart3, soon: "Phase 5" },
];

export const NAV_WORKSPACE: NavItem[] = [
  { label: "Team", href: "/team", icon: Users },
  { label: "Source health", href: "/sources", icon: Activity },
  { label: "Compliance", href: "/compliance", icon: ShieldCheck, soon: "Phase 6" },
  { label: "Settings", href: "/settings", icon: Settings, soon: "Phase 6" },
];
