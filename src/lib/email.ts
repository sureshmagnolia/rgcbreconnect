import "server-only";
import { mediaConfigured, sendViaScript } from "./media";

/** True if either Resend or the Apps Script can send email. */
export const emailConfigured = () =>
  !!(process.env.RESEND_API_KEY && process.env.RELAY_FROM_EMAIL) || mediaConfigured();

/**
 * Sends a plain-text email. Uses Resend when RESEND_API_KEY and RELAY_FROM_EMAIL are set;
 * otherwise falls back to the Google Apps Script (MEDIA_SCRIPT_URL), which sends from the
 * script owner's Gmail with a daily cap. Returns false if the email could not be sent.
 */
export async function sendEmail(opts: { to: string; subject: string; text: string; replyTo?: string | null }) {
  const subject = `[RGCB ReConnect] ${opts.subject.replace(/[\r\n]+/g, " ")}`.slice(0, 200);
  const key = process.env.RESEND_API_KEY, from = process.env.RELAY_FROM_EMAIL;
  if (key && from) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: opts.to, subject, text: opts.text, ...(opts.replyTo ? { reply_to: opts.replyTo } : {}) }),
    }).catch(() => null);
    if (res?.ok) return true;
  }
  return sendViaScript(opts.to, subject, opts.text.slice(0, 10000), opts.replyTo);
}
