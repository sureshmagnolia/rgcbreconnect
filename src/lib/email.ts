import "server-only";

/** Sends via Resend if configured; otherwise a no-op that returns false. */
export async function sendEmail(opts: { to: string; subject: string; text: string; replyTo?: string | null }) {
  const key = process.env.RESEND_API_KEY, from = process.env.RELAY_FROM_EMAIL;
  if (!key || !from) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: opts.to, subject: `[RGCB ReConnect] ${opts.subject}`, text: opts.text,
      ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
    }),
  });
  return res.ok;
}
