"use client";

import { CheckCircle2, Copy, KeyRound, Loader2, Mail, UserPlus } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { addMember } from "@/app/(portal)/team/actions";
import { copyText, Field, PasswordInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { addMemberSchema, generateTempPassword, ROLE_INFO, ROLES, type Role } from "@/lib/team/schemas";
import { cn } from "@/lib/utils";

type Prefill = { email: string; fullName: string; role: Role };

/** Rendered only while open, so the generated password is created in the browser, never on the server. */
function AddMemberForm({
  canSetPasswords,
  prefill,
  onClose,
}: {
  canSetPasswords: boolean;
  prefill?: Prefill;
  onClose: () => void;
}) {
  const [fullName, setFullName] = useState(prefill?.fullName ?? "");
  const [email, setEmail] = useState(prefill?.email ?? "");
  const [role, setRole] = useState<Role>(prefill?.role ?? "sdr");
  const [method, setMethod] = useState<"password" | "link">(canSetPasswords ? "password" : "link");
  const [password, setPassword] = useState(() => generateTempPassword());
  const [errors, setErrors] = useState<Partial<Record<"fullName" | "email" | "password" | "form", string>>>({});
  const [done, setDone] = useState<{ message: string; email: string; password?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = { fullName, email, role, method, password: method === "password" ? password : undefined };
    const parsed = addMemberSchema.safeParse(input);
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof typeof errors;
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = await addMember(input);
      if (!result.ok) {
        setErrors({ form: result.error });
        return;
      }
      setDone({ message: result.message, email: parsed.data.email, password: method === "password" ? password : undefined });
    });
  }

  if (done) {
    const loginUrl = `${window.location.origin}/login`;
    const details = [
      "Madvert Labs — Lead Portal",
      loginUrl,
      `Email: ${done.email}`,
      done.password ? `Temporary password: ${done.password}` : "Sign in with “Email link”.",
      done.password ? "Please change it after signing in (click your name → Account)." : "",
    ]
      .filter(Boolean)
      .join("\n");
    return (
      <div className="space-y-5" data-testid="add-member-done">
        <div className="flex items-start gap-3 rounded-2xl bg-success/8 p-4 ring-1 ring-success/20">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
          <p className="text-sm font-medium">{done.message}</p>
        </div>
        <div className="space-y-2">
          <p className="text-[13px] font-medium">Sign-in details to share privately</p>
          <pre className="rounded-xl bg-muted/70 p-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap ring-1 ring-border">
            {details}
          </pre>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => copyText(details, "Sign-in details copied")}>
            <Copy /> Copy details
          </Button>
          <Button variant="ink" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate data-testid="add-member-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" htmlFor="member-name" error={errors.fullName}>
          <TextInput
            id="member-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Sara Khan"
            autoComplete="off"
            autoFocus={!prefill}
            aria-invalid={Boolean(errors.fullName)}
          />
        </Field>
        <Field label="Work email" htmlFor="member-email" error={errors.email}>
          <TextInput
            id="member-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="sara@company.com"
            autoComplete="off"
            disabled={Boolean(prefill)}
            aria-invalid={Boolean(errors.email)}
          />
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-[13px] font-medium">Role</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {ROLES.map((r) => (
            <label
              key={r}
              className={cn(
                "flex cursor-pointer flex-col gap-1 rounded-xl p-3 ring-1 transition",
                role === r ? "bg-brand/6 ring-2 ring-brand/50" : "bg-white ring-border hover:ring-brand/30",
              )}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="radio"
                  name="role"
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="size-3.5 accent-[var(--brand-blue)]"
                />
                {ROLE_INFO[r].label}
              </span>
              <span className="text-[12px] leading-snug text-muted-foreground">{ROLE_INFO[r].description}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-[13px] font-medium">How will they sign in?</legend>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          {(
            [
              { value: "password", label: "Set a password", icon: KeyRound, disabled: !canSetPasswords },
              { value: "link", label: "Email link", icon: Mail, disabled: false },
            ] as const
          ).map(({ value, label, icon: Icon, disabled }) => (
            <button
              key={value}
              type="button"
              disabled={disabled}
              aria-pressed={method === value}
              onClick={() => setMethod(value)}
              className={cn(
                "flex h-9 items-center justify-center gap-2 rounded-lg text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45",
                method === value ? "bg-white text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        {method === "password" ? (
          <Field
            label="Temporary password"
            htmlFor="member-password"
            error={errors.password}
            hint="Share it privately. They can change it from their Account page."
          >
            <PasswordInput id="member-password" value={password} onChange={setPassword} generator invalid={Boolean(errors.password)} />
          </Field>
        ) : (
          <p className="rounded-xl bg-muted/60 px-3 py-2.5 text-[12.5px] text-muted-foreground">
            They open the portal, choose <span className="font-medium text-foreground">Email link</span> and get a sign-in
            email. This needs email sending set up in Supabase (README step 2.5).
            {canSetPasswords ? null : " Setting passwords needs the Supabase secret key on the server."}
          </p>
        )}
      </fieldset>

      {errors.form ? (
        <p role="alert" className="rounded-lg bg-hot-soft px-3 py-2 text-sm text-hot">
          {errors.form}
        </p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <UserPlus />}
          {prefill ? "Create account" : "Add to team"}
        </Button>
      </div>
    </form>
  );
}

export function AddMemberDialog({
  open,
  onOpenChange,
  canSetPasswords,
  prefill,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canSetPasswords: boolean;
  prefill?: Prefill;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      icon={<UserPlus />}
      title={prefill ? `Create ${prefill.fullName}'s account` : "Add a teammate"}
      description="Only people you add here can sign in to the portal."
      className="max-w-xl"
    >
      {open ? <AddMemberForm canSetPasswords={canSetPasswords} prefill={prefill} onClose={() => onOpenChange(false)} /> : null}
    </Modal>
  );
}
