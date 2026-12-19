import type { SupabaseClient } from "@supabase/supabase-js";
import { checkScript, mediaConfigured, type ScriptCheck } from "@/lib/media";
import { mediaHint } from "@/lib/setup-hints";
import { createAdminClient, hasServiceKey } from "@/lib/supabase/admin";
import { adminTestEmail } from "@/app/admin-actions";

type Row = { label: string; ok: boolean | null; detail: string };

/** Admin → Setup check: tests each piece of configuration and says how to fix what's missing. Shows no secret values. */
export async function SetupCheck({ supabase }: { supabase: SupabaseClient }) {
  const env = (k: string) => !!process.env[k];
  const url = process.env.MEDIA_SCRIPT_URL ?? "";
  const rows: Row[] = [];

  // Vercel environment variables (names only, never values)
  rows.push({ label: "Site address (NEXT_PUBLIC_SITE_URL)", ok: env("NEXT_PUBLIC_SITE_URL") && !process.env.NEXT_PUBLIC_SITE_URL!.includes("localhost"),
    detail: env("NEXT_PUBLIC_SITE_URL") ? (process.env.NEXT_PUBLIC_SITE_URL!.includes("localhost") ? "Still set to localhost. Use your real https:// address." : process.env.NEXT_PUBLIC_SITE_URL!) : "Not set. Email links will be broken. Add your https://… address in Vercel." });
  rows.push({ label: "Supabase secret key", ok: hasServiceKey(), detail: hasServiceKey() ? "Present" : "Add SUPABASE_SERVICE_ROLE_KEY in Vercel (Supabase → Project Settings → API Keys)." });
  rows.push({ label: "CRON_SECRET (daily job)", ok: (process.env.CRON_SECRET?.length ?? 0) >= 16, detail: (process.env.CRON_SECRET?.length ?? 0) >= 16 ? "Present" : "Add a random string of 32+ characters in Vercel." });
  rows.push({ label: "MEDIA_SCRIPT_URL", ok: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url),
    detail: !url ? "Not set." : /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) ? "Looks right" : mediaHint("looks wrong") });
  rows.push({ label: "MEDIA_SCRIPT_SECRET", ok: (process.env.MEDIA_SCRIPT_SECRET?.length ?? 0) >= 32,
    detail: !env("MEDIA_SCRIPT_SECRET") ? "Not set." : (process.env.MEDIA_SCRIPT_SECRET!.length >= 32 ? "Present" : "Too short: use 32+ characters, the same as SHARED_SECRET in the script.") });
  rows.push({ label: "Resend (optional)", ok: env("RESEND_API_KEY") && env("RELAY_FROM_EMAIL") ? true : null,
    detail: env("RESEND_API_KEY") ? "Set: used first for email" : "Not set: email goes through the Apps Script (fine)" });

  // The Apps Script itself
  let sc: ScriptCheck | null = null;
  if (mediaConfigured()) {
    try {
      sc = await checkScript();
      rows.push({ label: "Apps Script reachable and secret matches", ok: true, detail: `Version ${sc.version ?? 1}` });
      rows.push({ label: "Drive folder", ok: !sc.folderError, detail: sc.folderError ? `${sc.folderError}. Fix: ${mediaHint(sc.folderError)}` : `“${sc.folder}”` });
      rows.push({ label: "Gmail sending", ok: !sc.mailError,
        detail: sc.mailError ? `${sc.mailError}. Fix: ${mediaHint("permission")}` : `${sc.mailSentToday ?? 0} of ${sc.mailLimit} sent today · Gmail allows ${sc.mailQuota} more` });
    } catch (e) {
      const raw = (e as Error).message;
      rows.push({ label: "Apps Script reachable and secret matches", ok: false, detail: `${raw}. Fix: ${mediaHint(raw)}` });
    }
  } else rows.push({ label: "Apps Script", ok: false, detail: "Add MEDIA_SCRIPT_URL and MEDIA_SCRIPT_SECRET in Vercel, then redeploy. Steps: apps-script/README.md." });

  // Database
  if (hasServiceKey()) {
    const { error } = await createAdminClient().from("media_files").select("id", { head: true, count: "exact" });
    rows.push({ label: "Supabase secret key works", ok: !error, detail: error ? `${error.message}. Is it this project's service_role / secret key?` : "Yes" });
  }
  const tables: [string, string, string][] = [["scientists", "id", "0007"], ["trips", "id", "0009"], ["join_requests", "phone", "0010"], ["polls", "id", "0012"], ["member_suspensions", "user_id", "0014"], ["guide_claims", "profile_id", "0015"], ["units", "id", "0017"]];
  for (const [t, col, mig] of tables) {
    const { error } = await supabase.from(t).select(col).limit(1);
    rows.push({ label: `Database migration ${mig}`, ok: !error, detail: error ? `Not run yet: run supabase/migrations/${mig}_*.sql in Supabase → SQL Editor.` : "Done" });
  }

  return (
    <section className="space-y-4">
      <p className="text-sm text-stone-600">Checks each piece of setup. No secret values are shown. After changing anything in Vercel, redeploy and reload this page.</p>
      <ul className="card divide-y divide-stone-100 p-0 text-sm">
        {rows.map((r) => (
          <li key={r.label} className="flex gap-3 px-4 py-3">
            <span className="text-lg leading-5">{r.ok === null ? "➖" : r.ok ? "✅" : "❌"}</span>
            <span className="min-w-0 flex-1"><b>{r.label}</b><span className="block break-words text-stone-600">{r.detail}</span></span>
          </li>
        ))}
      </ul>
      <form action={adminTestEmail}><button className="btn-ghost">✉️ Send me a test email</button></form>
    </section>
  );
}
