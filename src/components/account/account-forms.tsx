"use client";

import { KeyRound, Loader2, UserRound } from "lucide-react";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { updateMyName } from "@/app/(portal)/account/actions";
import { Field, PasswordInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { passwordSchema, updateProfileSchema } from "@/lib/team/schemas";

function friendlyPasswordError(message: string, code?: string): string {
  if (code === "same_password" || /different from the old/i.test(message)) return "Choose a password you haven't used here before.";
  if (code === "reauthentication_needed" || /reauthenticat/i.test(message)) {
    return "For security, sign out, sign in again, then change your password.";
  }
  if (code === "weak_password" || /weak|should be at least/i.test(message)) return "That password is too weak. Make it longer.";
  return "Couldn't change your password. Please try again.";
}

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="glass rounded-[20px] p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2.5 text-[15px] font-semibold tracking-tight [&_svg]:size-[18px] [&_svg]:text-brand">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

export function ProfileForm({ fullName, email, roleLabel }: { fullName: string; email: string; roleLabel: string }) {
  const [name, setName] = useState(fullName);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateProfileSchema.safeParse({ fullName: name });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Invalid name");
    setError(null);
    startTransition(async () => {
      const result = await updateMyName(parsed.data);
      if (result.ok) toast.success(result.message);
      else setError(result.error);
    });
  }

  return (
    <Card icon={<UserRound />} title="Profile">
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="profile-name" error={error}>
            <TextInput id="profile-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Field label="Email" htmlFor="profile-email" hint={`Role: ${roleLabel}. Only an admin can change your email or role.`}>
            <TextInput id="profile-email" value={email} disabled readOnly />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" disabled={pending || name.trim() === fullName}>
            {pending ? <Loader2 className="animate-spin" /> : null} Save name
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function PasswordForm({ demo }: { demo: boolean }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) return setErrors({ password: parsed.error.issues[0]?.message });
    if (password !== confirm) return setErrors({ confirm: "The two passwords don't match" });
    setErrors({});
    if (demo) {
      toast.error("Demo mode: connect Supabase to change passwords.");
      return;
    }
    setPending(true);
    const { error } = await getSupabaseBrowserClient().auth.updateUser({ password });
    setPending(false);
    if (error) return setErrors({ form: friendlyPasswordError(error.message, error.code) });
    setPassword("");
    setConfirm("");
    toast.success("Password changed. Use it next time you sign in.");
  }

  return (
    <Card icon={<KeyRound />} title="Change password">
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New password" htmlFor="new-password" error={errors.password} hint="At least 8 characters, with a number.">
            <PasswordInput id="new-password" value={password} onChange={setPassword} invalid={Boolean(errors.password)} />
          </Field>
          <Field label="Repeat new password" htmlFor="confirm-password" error={errors.confirm}>
            <PasswordInput id="confirm-password" value={confirm} onChange={setConfirm} invalid={Boolean(errors.confirm)} />
          </Field>
        </div>
        {errors.form ? (
          <p role="alert" className="rounded-lg bg-hot-soft px-3 py-2 text-sm text-hot">
            {errors.form}
          </p>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={pending || !password}>
            {pending ? <Loader2 className="animate-spin" /> : <KeyRound />} Change password
          </Button>
        </div>
      </form>
    </Card>
  );
}
