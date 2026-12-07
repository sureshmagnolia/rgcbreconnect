import "server-only";
import { createHash, createHmac } from "node:crypto";

/**
 * Server-only client for the Google Drive media backend (apps-script/Code.gs).
 * MEDIA_SCRIPT_URL and MEDIA_SCRIPT_SECRET come from the server's environment (Vercel
 * settings), never from code or the browser.
 */
export const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
export const MEDIA_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"] as const;
export type MediaMime = (typeof MEDIA_MIME)[number];

export function mediaConfigured() {
  return !!process.env.MEDIA_SCRIPT_URL && (process.env.MEDIA_SCRIPT_SECRET?.length ?? 0) >= 32;
}

async function call<T>(action: string, fields: { id?: string; sha256?: string; [k: string]: unknown } = {}): Promise<T> {
  const url = process.env.MEDIA_SCRIPT_URL, secret = process.env.MEDIA_SCRIPT_SECRET;
  if (!url || !secret) throw new Error("Media storage is not configured");
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error("MEDIA_SCRIPT_URL looks wrong");
  const ts = Date.now();
  const sig = createHmac("sha256", secret).update([action, fields.id ?? "", fields.sha256 ?? "", ts].join("|")).digest("hex");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" }, // Apps Script reads the raw body
    body: JSON.stringify({ ...fields, action, ts, sig }),
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const out = (await res.json().catch(() => ({ error: `bad response (${res.status})` }))) as T & { error?: string };
  if (!res.ok || out.error) throw new Error(`Media backend: ${out.error ?? res.status}`);
  return out;
}

export async function uploadToDrive(bytes: Buffer, mime: MediaMime, name: string) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return call<{ id: string; size: number }>("upload", { data: bytes.toString("base64"), mime, name, sha256 });
}

export async function fetchFromDrive(driveId: string) {
  const out = await call<{ data: string; mime: string }>("get", { id: driveId });
  return Buffer.from(out.data, "base64");
}

export async function deleteFromDrive(driveId: string) {
  await call("delete", { id: driveId }).catch((e) => console.error("[media delete]", driveId, e.message));
}

export type ScriptCheck = { ok: boolean; version?: number; folder?: string; folderError?: string; mailQuota?: number;
  mailError?: string; mailLimit?: number; mailSentToday?: number };
/** Admin setup check: signature, Drive folder access and Gmail quota, without changing anything. */
export async function checkScript(): Promise<ScriptCheck> {
  return call<ScriptCheck>("check");
}

/** Essential email through the same script (sent from the script owner's Gmail). Returns false if not sent. */
export async function sendViaScript(to: string, subject: string, body: string, replyTo?: string | null, html?: string): Promise<boolean> {
  if (!mediaConfigured()) return false;
  const send = (withHtml: boolean) => {
    const parts = [to, replyTo ?? "", subject, body, ...(withHtml ? [html!] : [])];
    const sha256 = createHash("sha256").update(parts.join("\n"), "utf8").digest("hex");
    return call("mail", { to, replyTo: replyTo ?? "", subject, body, ...(withHtml ? { html } : {}), sha256 });
  };
  const rich = !!html && html.length <= 60000;
  try {
    await send(rich);
    return true;
  } catch (e) {
    // A script deployed before HTML support doesn't know the html field (checksum mismatch): send plain text.
    if (rich && /checksum mismatch/.test((e as Error).message)) {
      try { await send(false); return true; } catch (e2) { e = e2; }
    }
    console.error("[mail via script]", (e as Error).message);
    return false;
  }
}

/** Check the real file type from its first bytes, not from what the browser claims. */
export function sniffMime(b: Buffer): MediaMime | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (b.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (b.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}
