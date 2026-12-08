import { z } from "zod";

export const ROLES = ["sdr", "manager", "admin"] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  sdr: { label: "SDR", description: "Works leads: claims, contacts and moves their own leads." },
  manager: { label: "Manager", description: "Everything an SDR can, plus assigning leads and editing ICPs and sources." },
  admin: { label: "Admin", description: "Full control, including team, roles and settings." },
};

export const PASSWORD_MIN = 8;

/** Mirrors what Supabase Auth accepts (it rejects passwords over 72 bytes). */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
  .max(72, "Use 72 characters or fewer")
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), "Use letters and at least one number");

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email"));

export const addMemberSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter their name").max(80, "That name is too long"),
    email: emailSchema,
    role: roleSchema,
    method: z.enum(["password", "link"]),
    password: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.method !== "password") return;
    const result = passwordSchema.safeParse(value.password ?? "");
    if (!result.success) {
      ctx.addIssue({ code: "custom", path: ["password"], message: result.error.issues[0]?.message ?? "Invalid password" });
    }
  });
export type AddMemberInput = z.input<typeof addMemberSchema>;

export const memberIdSchema = z.uuid("Unknown team member");

export const updateMemberSchema = z
  .object({
    id: memberIdSchema,
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.role !== undefined || v.isActive !== undefined, "Nothing to change");

export const resetPasswordSchema = z.object({ id: memberIdSchema, password: passwordSchema });

export const revokeInviteSchema = z.object({ email: emailSchema });

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your name").max(80, "That name is too long"),
});

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

/** First validation message, for showing next to a form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form";
}

const PASSWORD_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * A readable temporary password (no 0/O/1/l/I look-alikes), e.g. "Kp7w-Rt3m-Xa9q".
 * Uses the Web Crypto API, available in browsers and Node.
 */
export function generateTempPassword(groups = 3, groupLength = 4): string {
  const bytes = new Uint32Array(groups * groupLength);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (n) => PASSWORD_ALPHABET[n % PASSWORD_ALPHABET.length]);
  // Guarantee at least one digit so it always satisfies passwordSchema.
  if (!chars.some((c) => /\d/.test(c))) chars[chars.length - 1] = String(2 + (bytes[0] % 8));
  const parts: string[] = [];
  for (let g = 0; g < groups; g++) parts.push(chars.slice(g * groupLength, (g + 1) * groupLength).join(""));
  return parts.join("-");
}
