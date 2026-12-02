import { z } from "zod";

export const signInSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
  rememberMe: z.boolean(),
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

export const forgotPasswordSchema = z.object({
  email: z.email("Enter a valid email address."),
});
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

const newPassword = z.string().min(8, "Use at least 8 characters.").max(128, "Use at most 128 characters.");

export const resetPasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords don't match." });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({ current: z.string().min(1, "Enter your current password."), password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords don't match." })
  .refine((v) => v.password !== v.current, { path: ["password"], message: "Choose a password you haven't used here." });
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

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

export const ACCEPTED_FILE_TYPES = [
  ".pdf",
  ".docx",
  ".pptx",
  ".xlsx",
  ".csv",
  ".epub",
  ".txt",
  ".md",
  ".markdown",
  ".mp3",
  ".m4a",
  ".wav",
  ".ogg",
  ".flac",
  ".mp4",
  ".webm",
] as const;
const MEDIA_TYPES = [".mp3", ".m4a", ".wav", ".ogg", ".flac", ".mp4", ".webm"];
/** Recordings are transcribed by a service that takes up to 25 MB per file. */
export const MAX_MEDIA_MB = 25;
export const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB ?? 50);

/** A user-facing reason the file can't be uploaded, or null if it's fine. */
export function fileProblem(file: { name: string; size: number }, maxMb = MAX_UPLOAD_MB): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_FILE_TYPES.some((ext) => name.endsWith(ext))) {
    return `${file.name}: upload a document (PDF, Word, PowerPoint, Excel, CSV, EPUB, text, Markdown) or a recording (MP3, M4A, WAV, OGG, FLAC, MP4, WebM).`;
  }
  if (file.size === 0) return `${file.name} is empty.`;
  if (MEDIA_TYPES.some((ext) => name.endsWith(ext)) && file.size > MAX_MEDIA_MB * 1024 * 1024) {
    return `${file.name} is larger than ${MAX_MEDIA_MB} MB (the limit for recordings).`;
  }
  if (file.size > maxMb * 1024 * 1024) return `${file.name} is larger than ${maxMb} MB.`;
  return null;
}

export const questionSchema = z.object({
  content: z.string().trim().min(1).max(4000, "Keep questions under 4,000 characters."),
});

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNext(value: string | null | undefined, fallback = "/app"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
