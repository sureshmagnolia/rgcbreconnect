import "server-only";
import { mediaConfigured, sendViaScript } from "./media";
import { renderEmail, type EmailContent } from "./email-template";

export type { EmailContent } from "./email-template";

/** True if either Resend or the Apps Script can send email. */
export const emailConfigured = () =>
  !!(process.env.RESEND_API_KEY && process.env.RELAY_FROM_EMAIL) || mediaConfigured();

/**
 * Sends an email: branded HTML (from `content`) with a plain-text alternative, or plain text only (`text`).
 * Uses Resend when RESEND_API_KEY and RELAY_FROM_EMAIL are set; otherwise the Google Apps Script
 * (MEDIA_SCRIPT_URL), which sends from the script owner's Gmail with a daily cap.
 * Returns false if the email could not be sent.
 */
export async function sendEmail(opts: { to: string; subject: string; replyTo?: string | null } &
  ({ content: EmailContent; text?: never } | { text: string; content?: never })) {
  const subject = `${opts.subject.replace(/[\r\n]+/g, " ")}`.slice(0, 200);
  const { html, text } = opts.content ? renderEmail(opts.content) : { html: undefined, text: opts.text };
  const key = process.env.RESEND_API_KEY, from = process.env.RELAY_FROM_EMAIL;
  if (key && from) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: opts.to, subject, text, ...(html ? { html } : {}), ...(opts.replyTo ? { reply_to: opts.replyTo } : {}) }),
    }).catch(() => null);
    if (res?.ok) return true;
  }
  return sendViaScript(opts.to, subject, text.slice(0, 10000), opts.replyTo, html);
}
