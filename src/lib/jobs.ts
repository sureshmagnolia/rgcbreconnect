import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "./email";
import { siteUrl } from "./email-template";

type Opted = { profile_id: string; email: string | null; profiles: { user_id: string | null; full_name: string; batch_year: number | null; country: string | null; current_org: string | null; status: string } };

/**
 * Coffee roulette: on the 1st of each month (IST), pair everyone who opted in, preferring people from
 * different batches and countries, and introduce each pair by email and in-app. Safe to re-run.
 */
export async function pairCoffee(admin: SupabaseClient, today: string): Promise<number> {
  const round = `${today.slice(0, 7)}-01`;
  const { count } = await admin.from("coffee_pairs").select("id", { count: "exact", head: true }).eq("round", round);
  if (count) return 0;
  const { data } = await admin.from("profile_contacts")
    .select("profile_id, email, profiles!inner(user_id, full_name, batch_year, country, current_org, status)")
    .eq("coffee_opt_in", true).eq("profiles.status", "verified");
  const people = ((data ?? []) as unknown as Opted[]).filter((p) => p.profiles?.user_id);
  if (people.length < 2) return 0;

  // Avoid repeating last month's pairs.
  const { data: last } = await admin.from("coffee_pairs").select("a, b").order("round", { ascending: false }).limit(500);
  const met = new Set((last ?? []).map((r) => [r.a, r.b].sort().join()));
  const pool = people.sort(() => Math.random() - 0.5);
  const pairs: [Opted, Opted][] = [];
  while (pool.length >= 2) {
    const a = pool.shift()!;
    const score = (b: Opted) =>
      (b.profiles.batch_year !== a.profiles.batch_year ? 2 : 0) + (b.profiles.country !== a.profiles.country ? 1 : 0)
      - (met.has([a.profile_id, b.profile_id].sort().join()) ? 10 : 0);
    let best = 0;
    pool.forEach((b, i) => { if (score(b) > score(pool[best])) best = i; });
    pairs.push([a, pool.splice(best, 1)[0]]);
  }
  if (pool.length === 1) pairs.push([pool[0], pairs[0][0]]); // odd one out joins the first pair's first person

  await admin.from("coffee_pairs").insert(pairs.map(([a, b]) => ({ round, a: a.profile_id, b: b.profile_id })));
  const site = siteUrl();
  for (const [a, b] of pairs) {
    await admin.from("notifications").insert([
      { user_id: a.profiles.user_id, kind: "coffee", actor_id: b.profiles.user_id },
      { user_id: b.profiles.user_id, kind: "coffee", actor_id: a.profiles.user_id },
    ]);
    for (const [me, other] of [[a, b], [b, a]] as const) {
      if (!me.email) continue;
      const first = me.profiles.full_name.split(" ")[0];
      await sendEmail({
        to: me.email,
        replyTo: other.email ?? undefined,
        subject: `☕ Your RGCB coffee match: ${other.profiles.full_name}`,
        content: {
          theme: "coffee", icon: "☕", heading: "Your coffee match is here",
          preheader: `This month you're paired with ${other.profiles.full_name}`,
          greeting: `Hi ${first},`,
          paragraphs: [
            `This month's coffee roulette pairs you with ${other.profiles.full_name}.`,
            "Reply to this email to say hello (it goes straight to them), and find 20 minutes for a video chat this month.",
          ],
          details: [
            ["Match", other.profiles.full_name],
            ...(other.profiles.batch_year ? [["Batch", String(other.profiles.batch_year)] as [string, string]] : []),
            ...(other.profiles.current_org ? [["Now at", other.profiles.current_org] as [string, string]] : []),
          ],
          cta: { label: `See ${other.profiles.full_name.split(" ")[0]}'s profile`, url: `${site}/members/${other.profile_id}` },
          signoff: "Enjoy the chat!\nYour RGCB ReConnect team",
          reason: "You opted in to coffee roulette. Turn it off any time on your profile.",
        },
      });
    }
  }
  return pairs.length;
}

type Work = { "put-code": number; title?: { title?: { value?: string } } };

/**
 * Paper alerts: once a week, look up each member's public ORCID works and tell them about new ones,
 * suggesting a shout-out. The first time we see a member, we just remember what's there.
 */
export async function orcidAlerts(admin: SupabaseClient): Promise<number> {
  const { data } = await admin.from("profiles").select("id, user_id, orcid").eq("status", "verified").not("orcid", "is", null).limit(300);
  const members = (data ?? []) as { id: string; user_id: string | null; orcid: string }[];
  let alerts = 0;
  for (let i = 0; i < members.length; i += 10) {
    await Promise.all(members.slice(i, i + 10).map(async (m) => {
      if (!m.user_id || !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(m.orcid)) return;
      try {
        const r = await fetch(`https://pub.orcid.org/v3.0/${m.orcid}/works`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) return;
        const j = (await r.json()) as { group?: { "work-summary"?: Work[] }[] };
        const works = (j.group ?? []).map((g) => g["work-summary"]?.[0]).filter((w): w is Work => !!w)
          .map((w) => ({ code: String(w["put-code"]), title: w.title?.title?.value ?? "Untitled work" }));
        if (!works.length) return;
        const { data: seen } = await admin.from("orcid_seen").select("put_code").eq("profile_id", m.id);
        const known = new Set((seen ?? []).map((s) => s.put_code));
        const fresh = works.filter((w) => !known.has(w.code));
        if (!fresh.length) return;
        await admin.from("orcid_seen").upsert(fresh.map((w) => ({ profile_id: m.id, put_code: w.code })), { onConflict: "profile_id,put_code" });
        if (known.size === 0) return; // first look: remember, don't announce the whole back catalogue
        await admin.from("notifications").insert(fresh.slice(0, 3).map((w) => ({ user_id: m.user_id, kind: "paper", detail: w.title.slice(0, 200) })));
        alerts += Math.min(fresh.length, 3);
      } catch { /* ORCID unreachable or slow: try again next week */ }
    }));
  }
  return alerts;
}
