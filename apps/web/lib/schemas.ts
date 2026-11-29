import { z } from "zod";

export const signInSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});
export type SignInValues = z.infer<typeof signInSchema>;

export const signUpSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(100),
  email: z.email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Use at least 8 characters.")
    .max(128, "Use at most 128 characters."),
});
export type SignUpValues = z.infer<typeof signUpSchema>;

export const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Give your workspace a name.").max(100, "Use at most 100 characters."),
  icon: z.string().trim().max(64).optional(),
});
export type WorkspaceValues = z.infer<typeof workspaceSchema>;

export const inviteSchema = z.object({
  email: z.email("Enter a valid email address."),
  role: z.enum(["admin", "editor", "viewer"]),
});
export type InviteValues = z.infer<typeof inviteSchema>;

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNext(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
