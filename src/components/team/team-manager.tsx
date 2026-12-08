"use client";

import { ChevronDown, KeyRound, Loader2, Mail, ShieldCheck, UserCheck, UserPlus, Users, UserX, X } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { resetMemberPassword, revokeInvite, updateMember } from "@/app/(portal)/team/actions";
import { copyText, Field, PasswordInput } from "@/components/forms/fields";
import { InitialsAvatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Tooltip } from "@/components/ui/tooltip";
import { generateTempPassword, passwordSchema, ROLE_INFO, ROLES, type ActionResult, type Role } from "@/lib/team/schemas";
import type { TeamData, TeamInvite, TeamMember } from "@/lib/team/types";
import { cn } from "@/lib/utils";
import { AddMemberDialog } from "./add-member-dialog";

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const formatDate = (iso: string) => dateFormat.format(new Date(iso));

function report(result: ActionResult) {
  if (result.ok) toast.success(result.message);
  else toast.error(result.error);
}

function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge variant={role === "admin" ? "brand" : "outline"} className="gap-1">
      {role === "admin" ? <ShieldCheck /> : null}
      {ROLE_INFO[role].label}
    </Badge>
  );
}

function ResetPasswordForm({ member, onClose }: { member: TeamMember; onClose: () => void }) {
  const [password, setPassword] = useState(() => generateTempPassword());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = passwordSchema.safeParse(password);
        if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Invalid password");
        setError(null);
        startTransition(async () => {
          const result = await resetMemberPassword({ id: member.id, password });
          report(result);
          if (result.ok) {
            await copyText(`Email: ${member.email}\nNew password: ${password}`, "New sign-in details copied");
            onClose();
          }
        });
      }}
    >
      <Field label="New password" htmlFor="reset-password" error={error} hint="It's copied for you when you save. Share it privately.">
        <PasswordInput id="reset-password" value={password} onChange={setPassword} generator invalid={Boolean(error)} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <KeyRound />} Set password
        </Button>
      </div>
    </form>
  );
}

function MemberRow({
  member,
  isMe,
  canManage,
  canSetPasswords,
  onResetPassword,
  onToggleActive,
}: {
  member: TeamMember;
  isMe: boolean;
  canManage: boolean;
  canSetPasswords: boolean;
  onResetPassword: () => void;
  onToggleActive: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const editable = canManage && !isMe;
  return (
    <li
      data-testid="member-row"
      className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5", !member.isActive && "opacity-60")}
    >
      <div className="flex min-w-0 flex-1 basis-[220px] items-center gap-3">
        <InitialsAvatar name={member.fullName} className="size-9 text-[12.5px]" />
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate text-[14px] font-semibold">
            {member.fullName}
            {isMe ? <Badge variant="neutral">You</Badge> : null}
            {!member.isActive ? <Badge className="bg-hot-soft text-hot">Deactivated</Badge> : null}
          </p>
          <p className="truncate text-[12.5px] text-muted-foreground">{member.email}</p>
        </div>
      </div>

      <p className="hidden shrink-0 text-[12.5px] whitespace-nowrap text-subtle-foreground md:block">Joined {formatDate(member.createdAt)}</p>

      <div className="flex items-center gap-1.5">
        {editable ? (
          <label className="relative">
            <span className="sr-only">Role for {member.fullName}</span>
            <select
              value={member.role}
              disabled={pending || !member.isActive}
              data-testid="member-role"
              onChange={(e) => {
                const role = e.target.value as Role;
                startTransition(async () => report(await updateMember({ id: member.id, role })));
              }}
              className="h-8 cursor-pointer appearance-none rounded-lg bg-white pr-7 pl-2.5 text-[13px] font-medium ring-1 ring-border transition outline-none hover:ring-brand/30 focus:ring-2 focus:ring-ring/50 disabled:cursor-default disabled:opacity-60"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_INFO[r].label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-subtle-foreground" />
          </label>
        ) : (
          <RoleBadge role={member.role} />
        )}

        {editable ? (
          <>
            {canSetPasswords ? (
              <Tooltip content="Set a new password">
                <Button variant="ghost" size="icon-sm" aria-label={`Reset password for ${member.fullName}`} onClick={onResetPassword}>
                  <KeyRound />
                </Button>
              </Tooltip>
            ) : null}
            <Tooltip content={member.isActive ? "Deactivate (blocks sign-in)" : "Reactivate"}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${member.isActive ? "Deactivate" : "Reactivate"} ${member.fullName}`}
                onClick={onToggleActive}
                className={member.isActive ? "hover:text-hot" : "hover:text-success"}
              >
                {member.isActive ? <UserX /> : <UserCheck />}
              </Button>
            </Tooltip>
          </>
        ) : null}
      </div>
    </li>
  );
}

function InviteRow({
  invite,
  canSetPasswords,
  onCreateAccount,
}: {
  invite: TeamInvite;
  canSetPasswords: boolean;
  onCreateAccount: () => void;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <li data-testid="invite-row" className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
      <div className="flex min-w-0 flex-1 basis-[220px] items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-subtle-foreground ring-1 ring-border">
          <Mail className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium">{invite.fullName ?? invite.email}</p>
          <p className="truncate text-[12.5px] text-muted-foreground">
            {invite.fullName ? `${invite.email} · ` : ""}invited {formatDate(invite.createdAt)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <RoleBadge role={invite.role} />
        {canSetPasswords ? (
          <Button variant="secondary" size="sm" onClick={onCreateAccount}>
            <KeyRound /> Set password
          </Button>
        ) : null}
        <Tooltip content="Revoke invite">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Revoke invite for ${invite.email}`}
            disabled={pending}
            className="hover:text-hot"
            onClick={() => startTransition(async () => report(await revokeInvite({ email: invite.email })))}
          >
            {pending ? <Loader2 className="animate-spin" /> : <X />}
          </Button>
        </Tooltip>
      </div>
    </li>
  );
}

export function TeamManager({ data }: { data: TeamData }) {
  const { members, invites, canManage, canSetPasswords, meId } = data;
  const [adding, setAdding] = useState(false);
  const [prefill, setPrefill] = useState<TeamInvite | null>(null);
  const [resetFor, setResetFor] = useState<TeamMember | null>(null);
  const [toggleFor, setToggleFor] = useState<TeamMember | null>(null);
  const [toggling, startToggle] = useTransition();
  const active = members.filter((m) => m.isActive).length;

  return (
    <div className="space-y-5">
      <section className="glass overflow-hidden rounded-[20px]" aria-labelledby="members-heading">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <Users className="size-[18px] text-brand" />
            <h2 id="members-heading" className="text-[15px] font-semibold tracking-tight">
              Members
            </h2>
            <Badge variant="neutral" data-testid="member-count">
              {active} active
            </Badge>
          </div>
          {canManage ? (
            <Button variant="primary" size="sm" onClick={() => setAdding(true)} data-testid="add-member">
              <UserPlus /> Add teammate
            </Button>
          ) : null}
        </header>
        <ul className="divide-y divide-border/70">
          {members.map((m) => (
            <MemberRow
              key={m.id}
              member={m}
              isMe={m.id === meId}
              canManage={canManage}
              canSetPasswords={canSetPasswords}
              onResetPassword={() => setResetFor(m)}
              onToggleActive={() => setToggleFor(m)}
            />
          ))}
        </ul>
      </section>

      {canManage && invites.length > 0 ? (
        <section className="glass overflow-hidden rounded-[20px]" aria-labelledby="invites-heading">
          <header className="border-b border-border/70 px-4 py-3.5 sm:px-5">
            <h2 id="invites-heading" className="text-[15px] font-semibold tracking-tight">
              Waiting to sign in
            </h2>
            <p className="text-[12.5px] text-muted-foreground">
              Invited people who haven&apos;t signed in yet. They can use an email link, or you can set a password for them.
            </p>
          </header>
          <ul className="divide-y divide-border/70">
            {invites.map((inv) => (
              <InviteRow key={inv.email} invite={inv} canSetPasswords={canSetPasswords} onCreateAccount={() => setPrefill(inv)} />
            ))}
          </ul>
        </section>
      ) : null}

      {!canManage ? (
        <p className="text-[13px] text-muted-foreground">Only admins can add people or change roles.</p>
      ) : null}

      <AddMemberDialog open={adding} onOpenChange={setAdding} canSetPasswords={canSetPasswords} />
      <AddMemberDialog
        open={prefill !== null}
        onOpenChange={(open) => !open && setPrefill(null)}
        canSetPasswords={canSetPasswords}
        prefill={prefill ? { email: prefill.email, fullName: prefill.fullName ?? prefill.email.split("@")[0], role: prefill.role } : undefined}
      />

      <Modal
        open={resetFor !== null}
        onOpenChange={(open) => !open && setResetFor(null)}
        icon={<KeyRound />}
        title={`New password for ${resetFor?.fullName ?? ""}`}
        description="Their old password stops working immediately."
      >
        {resetFor ? <ResetPasswordForm member={resetFor} onClose={() => setResetFor(null)} /> : null}
      </Modal>

      <Modal
        open={toggleFor !== null}
        onOpenChange={(open) => !open && setToggleFor(null)}
        icon={toggleFor?.isActive ? <UserX /> : <UserCheck />}
        title={toggleFor?.isActive ? `Deactivate ${toggleFor.fullName}?` : `Reactivate ${toggleFor?.fullName ?? ""}?`}
        description={
          toggleFor?.isActive
            ? "They are signed out and can't sign in again. Their leads and history stay. You can reactivate them any time."
            : "They can sign in again with their existing password or an email link."
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setToggleFor(null)}>
            Cancel
          </Button>
          <Button
            variant={toggleFor?.isActive ? "ink" : "primary"}
            disabled={toggling}
            data-testid="confirm-toggle"
            onClick={() => {
              const target = toggleFor;
              if (!target) return;
              startToggle(async () => {
                report(await updateMember({ id: target.id, isActive: !target.isActive }));
                setToggleFor(null);
              });
            }}
          >
            {toggling ? <Loader2 className="animate-spin" /> : null}
            {toggleFor?.isActive ? "Deactivate" : "Reactivate"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
