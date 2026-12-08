import type { Role } from "./schemas";

export type TeamMember = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
};

export type TeamInvite = { email: string; fullName: string | null; role: Role; createdAt: string };

export type TeamData = {
  mode: "demo" | "live";
  meId: string;
  /** Only admins can add people, change roles and reset passwords. */
  canManage: boolean;
  /** The server has the Supabase secret key, so admins can set passwords directly. */
  canSetPasswords: boolean;
  members: TeamMember[];
  invites: TeamInvite[];
};
