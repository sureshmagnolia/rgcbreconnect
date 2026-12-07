/**
 * Branded HTML emails for RGCB ReConnect.
 *
 * Email apps (Gmail, Outlook, Apple Mail) ignore modern CSS, so this uses tables and inline styles only,
 * a PNG logo (SVG is blocked by Gmail/Outlook), and always ships a plain-text version alongside.
 * Every string is HTML-escaped: member names and messages can never inject markup.
 */

export type EmailTheme = "brand" | "celebrate" | "coffee" | "alert" | "neutral";

export type EmailContent = {
  /** Shown in the inbox list after the subject. */
  preheader?: string;
  theme?: EmailTheme;
  /** Big emoji in a circle above the heading. */
  icon?: string;
  heading: string;
  greeting?: string;
  paragraphs: string[];
  /** A quoted message (e.g. a member's note), shown in a tinted box. */
  quote?: { text: string; by?: string };
  /** A small "card" of facts, e.g. [["Batch", "2003"], ["Lab", "Dr. X"]]. */
  details?: [string, string][];
  cta?: { label: string; url: string };
  /** Small grey text under the button. */
  note?: string;
  signoff?: string;
  /** Why they got this email (footer). */
  reason?: string;
};

const THEMES: Record<EmailTheme, { band: string; accent: string; soft: string; ink: string }> = {
  brand:     { band: "linear-gradient(90deg,#1e7a45,#1f6f67,#2a5ea8)", accent: "#1f6f67", soft: "#eef7f6", ink: "#0e332f" },
  celebrate: { band: "linear-gradient(90deg,#e8590c,#d6336c,#7048e8)", accent: "#c2255c", soft: "#fff0f6", ink: "#5c0f2e" },
  coffee:    { band: "linear-gradient(90deg,#8d5524,#c68642,#1f6f67)", accent: "#8d5524", soft: "#fbf3ea", ink: "#4a2a10" },
  alert:     { band: "linear-gradient(90deg,#868e96,#495057)",          accent: "#495057", soft: "#f1f3f5", ink: "#212529" },
  neutral:   { band: "linear-gradient(90deg,#1f6f67,#2a5ea8)",          accent: "#2a5ea8", soft: "#edf2fb", ink: "#16325c" },
};
// Solid fallback for clients that drop gradients (Outlook).
const SOLID: Record<EmailTheme, string> = { brand: "#1f6f67", celebrate: "#c2255c", coffee: "#8d5524", alert: "#495057", neutral: "#2a5ea8" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Escape, then keep line breaks. */
const para = (s: string) => esc(s).replace(/\r?\n/g, "<br>");

/** Public site address, for links and the logo. */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return raw.replace(/\/+$/, "");
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const t = THEMES[c.theme ?? "brand"], solid = SOLID[c.theme ?? "brand"];
  const site = siteUrl();
  const logo = site
    ? `<img src="${esc(site)}/email/logo.png" width="96" alt="RGCB ReConnect" style="display:block;margin:0 auto;width:96px;height:auto;border:0;outline:none">`
    : `<div style="font:700 22px ${FONT};color:#1e7a45;text-align:center">RGCB <span style="color:#1e7a45">ReConnect</span></div>`;

  const blocks: string[] = [];
  if (c.icon) {
    blocks.push(`<tr><td align="center" style="padding:4px 0 8px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" valign="middle" width="64" height="64"
        style="width:64px;height:64px;border-radius:32px;background:${t.soft};font-size:32px;line-height:64px;text-align:center">${esc(c.icon)}</td></tr></table>
    </td></tr>`);
  }
  blocks.push(`<tr><td align="center" style="padding:4px 0 18px;font:700 24px/1.3 ${FONT};color:${t.ink}">${esc(c.heading)}</td></tr>`);
  if (c.greeting) blocks.push(`<tr><td style="padding:0 0 12px;font:600 16px/1.6 ${FONT};color:#212529">${esc(c.greeting)}</td></tr>`);
  for (const p of c.paragraphs) blocks.push(`<tr><td style="padding:0 0 14px;font:400 16px/1.65 ${FONT};color:#343a40">${para(p)}</td></tr>`);
  if (c.quote) {
    blocks.push(`<tr><td style="padding:4px 0 18px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="4" style="width:4px;background:${t.accent};border-radius:2px"></td>
        <td style="padding:14px 16px;background:${t.soft};border-radius:0 8px 8px 0;font:400 15px/1.65 ${FONT};color:#212529">
          ${para(c.quote.text)}${c.quote.by ? `<div style="margin-top:8px;font:600 13px ${FONT};color:${t.accent}">— ${esc(c.quote.by)}</div>` : ""}
        </td></tr></table></td></tr>`);
  }
  if (c.details?.length) {
    const rows = c.details.map(([k, v]) => `<tr>
      <td style="padding:8px 14px;font:600 12px ${FONT};color:#868e96;text-transform:uppercase;letter-spacing:.04em;white-space:nowrap;vertical-align:top">${esc(k)}</td>
      <td style="padding:8px 14px;font:400 15px ${FONT};color:#212529">${para(v)}</td></tr>`).join("");
    blocks.push(`<tr><td style="padding:2px 0 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"
      style="border:1px solid #e9ecef;border-radius:10px;background:#fcfcfb">${rows}</table></td></tr>`);
  }
  if (c.cta) {
    blocks.push(`<tr><td align="center" style="padding:6px 0 10px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="${solid}" style="border-radius:999px;background:${t.accent}">
        <a href="${esc(c.cta.url)}" target="_blank" style="display:inline-block;padding:13px 30px;font:700 15px ${FONT};color:#ffffff;text-decoration:none;border-radius:999px">${esc(c.cta.label)} &rarr;</a>
      </td></tr></table></td></tr>`);
  }
  if (c.note) blocks.push(`<tr><td align="center" style="padding:4px 0 8px;font:400 13px/1.6 ${FONT};color:#868e96">${para(c.note)}</td></tr>`);
  blocks.push(`<tr><td style="padding:16px 0 0;font:400 15px/1.6 ${FONT};color:#495057">${para(c.signoff ?? "With warm wishes,\nYour RGCB ReConnect team")}</td></tr>`);

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f1ec;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(c.preheader ?? c.paragraphs[0] ?? "")}&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec">
<tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td align="center" style="padding:0 0 18px">${site ? `<a href="${esc(site)}" target="_blank" style="text-decoration:none">${logo}</a>` : logo}</td></tr>
    <tr><td style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.06)">
      <div style="height:6px;line-height:6px;font-size:0;background:${solid};background-image:${t.band}">&nbsp;</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:28px 32px 30px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${blocks.join("\n")}</table>
      </td></tr></table>
    </td></tr>
    <tr><td align="center" style="padding:22px 24px 6px;font:400 12px/1.6 ${FONT};color:#868e96">
      ${c.reason ? `${esc(c.reason)}<br>` : ""}
      ${site ? `<a href="${esc(site)}/home" style="color:#1f6f67;text-decoration:none;font-weight:600">Open ReConnect</a> &nbsp;·&nbsp;
      <a href="${esc(site)}/profile" style="color:#1f6f67;text-decoration:none">Your profile &amp; privacy</a>` : ""}
    </td></tr>
    <tr><td align="center" style="padding:6px 24px 0;font:400 11px/1.6 ${FONT};color:#adb5bd">
      RGCB ReConnect is an independent, volunteer-run alumni network.<br>It is not operated or endorsed by BRIC-Rajiv Gandhi Centre for Biotechnology.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;

  const text = [
    c.heading, "",
    ...(c.greeting ? [c.greeting, ""] : []),
    ...c.paragraphs.flatMap((p) => [p, ""]),
    ...(c.quote ? [c.quote.text.split("\n").map((l) => `> ${l}`).join("\n") + (c.quote.by ? `\n> — ${c.quote.by}` : ""), ""] : []),
    ...(c.details?.length ? [c.details.map(([k, v]) => `${k}: ${v}`).join("\n"), ""] : []),
    ...(c.cta ? [`${c.cta.label}: ${c.cta.url}`, ""] : []),
    ...(c.note ? [c.note, ""] : []),
    c.signoff ?? "With warm wishes,\nYour RGCB ReConnect team",
    "", "—",
    ...(c.reason ? [c.reason] : []),
    "RGCB ReConnect is an independent, volunteer-run alumni network, not operated or endorsed by BRIC-RGCB.",
  ].join("\n");

  return { html, text };
}
