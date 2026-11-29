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

export function verificationEmail(to: string, name: string, url: string): Email {
  const safeUrl = escapeHtml(url);
  return {
    to,
    subject: "Verify your email for Elucen",
    text: `Hi ${name || "there"},\n\nConfirm your email address to finish setting up Elucen:\n${url}\n\nIf you didn't create an account, you can ignore this email.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
<h2 style="margin:0 0 12px">Verify your email</h2>
<p>Hi ${escapeHtml(name || "there")}, confirm your email address to finish setting up Elucen.</p>
<p><a href="${safeUrl}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Verify email</a></p>
<p style="color:#666;font-size:13px">If you didn't create an account, you can ignore this email.</p>
</div>`,
  };
}
