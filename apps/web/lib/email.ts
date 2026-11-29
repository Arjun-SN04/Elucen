import nodemailer, { type Transporter } from "nodemailer";

import { serverEnv } from "./server-env";

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (!transporter) {
    const env = serverEnv();
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      // Port 465 is TLS from the first byte ("SMTPS"); 587 upgrades with STARTTLS.
      secure: env.SMTP_PORT === 465,
      requireTLS: env.SMTP_STARTTLS && env.SMTP_PORT !== 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    });
  }
  return transporter;
}

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export async function sendEmail(email: Email): Promise<void> {
  try {
    await getTransporter().sendMail({ from: serverEnv().SMTP_FROM, ...email });
  } catch (error) {
    console.error("email_send_failed", { domain: email.to.split("@")[1], error: String(error) });
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A simple, email-client-safe layout with one call-to-action button. */
function layout({ title, intro, button, url, footer }: { title: string; intro: string; button: string; url: string; footer: string }) {
  const safeUrl = escapeHtml(url);
  return `<!doctype html><html><body style="margin:0;background:#f6f6f7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px">
<tr><td style="padding:28px 28px 0"><span style="display:inline-block;background:#18181b;color:#fff;border-radius:8px;padding:6px 10px;font-weight:600;font-size:14px">Elucen</span></td></tr>
<tr><td style="padding:20px 28px 8px"><h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h1>
<p style="margin:0 0 20px;line-height:1.6;color:#3f3f46">${intro}</p>
<a href="${safeUrl}" style="display:inline-block;background:#18181b;color:#ffffff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(button)}</a>
<p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#71717a">If the button doesn't work, paste this link into your browser:<br><a href="${safeUrl}" style="color:#52525b;word-break:break-all">${safeUrl}</a></p></td></tr>
<tr><td style="padding:16px 28px 28px;font-size:13px;color:#71717a;line-height:1.5">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

export function verificationEmail(to: string, name: string, url: string): Email {
  return {
    to,
    subject: "Verify your email for Elucen",
    text: `Hi ${name || "there"},\n\nConfirm your email address to finish setting up Elucen:\n${url}\n\nIf you didn't create an account, you can ignore this email.`,
    html: layout({
      title: "Verify your email",
      intro: `Hi ${escapeHtml(name || "there")}, confirm your email address to finish setting up Elucen.`,
      button: "Verify email",
      url,
      footer: "If you didn't create an account, you can ignore this email.",
    }),
  };
}

export function resetPasswordEmail(to: string, name: string, url: string): Email {
  return {
    to,
    subject: "Reset your Elucen password",
    text: `Hi ${name || "there"},\n\nSomeone (hopefully you) asked to reset your Elucen password. Choose a new one here:\n${url}\n\nThe link works for 1 hour. If you didn't ask for this, ignore this email; your password stays the same.`,
    html: layout({
      title: "Reset your password",
      intro: `Hi ${escapeHtml(name || "there")}, we received a request to reset your Elucen password. The link works for 1 hour.`,
      button: "Choose a new password",
      url,
      footer: "If you didn't ask for this, you can ignore this email. Your password stays the same.",
    }),
  };
}

export function passwordChangedEmail(to: string, name: string, signInUrl: string): Email {
  return {
    to,
    subject: "Your Elucen password was changed",
    text: `Hi ${name || "there"},\n\nYour Elucen password was just changed, and you were signed out on all devices.\n\nIf this wasn't you, reset your password right away: ${signInUrl}`,
    html: layout({
      title: "Your password was changed",
      intro: `Hi ${escapeHtml(name || "there")}, your Elucen password was just changed, and you were signed out on all devices.`,
      button: "Sign in",
      url: signInUrl,
      footer: "If this wasn't you, use \u201cForgot password\u201d on the sign-in page right away.",
    }),
  };
}
