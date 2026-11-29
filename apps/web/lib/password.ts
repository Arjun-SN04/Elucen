export interface PasswordStrength {
  /** 0 (empty) to 4 (strong). */
  score: 0 | 1 | 2 | 3 | 4;
  label: "" | "Too short" | "Weak" | "Fair" | "Good" | "Strong";
  hint: string;
}

const COMMON = new Set(["password", "12345678", "123456789", "qwertyui", "iloveyou", "letmein1", "password1", "elucen123"]);

/** A quick, local estimate to guide people while they type. The server enforces the rules. */
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: "", hint: "" };
  if (password.length < 8) return { score: 1, label: "Too short", hint: "Use at least 8 characters." };
  if (COMMON.has(password.toLowerCase())) return { score: 1, label: "Weak", hint: "This password is too common." };
  let points = 0;
  if (password.length >= 12) points += 1;
  if (password.length >= 16) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password)) points += 1;
  if (/[^A-Za-z0-9]/.test(password)) points += 1;
  if (/^(.)\1+$/.test(password)) points = 0;
  if (points <= 1) return { score: 2, label: "Weak", hint: "Add length, numbers or symbols." };
  if (points === 2) return { score: 2, label: "Fair", hint: "A longer password is harder to guess." };
  if (points === 3) return { score: 3, label: "Good", hint: "" };
  return { score: 4, label: "Strong", hint: "" };
}
