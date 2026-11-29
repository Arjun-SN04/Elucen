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

export const linkSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "Paste a link.")
    .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), "Enter a full link starting with https://"),
  title: z.string().trim().max(500).optional(),
});
export type LinkValues = z.infer<typeof linkSchema>;

export const ACCEPTED_FILE_TYPES = [".pdf", ".docx", ".txt", ".md", ".markdown"] as const;
export const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB ?? 50);

/** A user-facing reason the file can't be uploaded, or null if it's fine. */
export function fileProblem(file: { name: string; size: number }, maxMb = MAX_UPLOAD_MB): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_FILE_TYPES.some((ext) => name.endsWith(ext))) {
    return `${file.name}: upload a PDF, Word (.docx), text or Markdown file.`;
  }
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > maxMb * 1024 * 1024) return `${file.name} is larger than ${maxMb} MB.`;
  return null;
}

export const questionSchema = z.object({
  content: z.string().trim().min(1).max(4000, "Keep questions under 4,000 characters."),
});

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNext(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
