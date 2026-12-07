import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/email-template";
import { PROGRAMS, todayIST } from "@/lib/constants";
import { orcidAlerts, pairCoffee } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Runs once a day (vercel.json → 00:30 UTC = 6:00 am IST). Vercel sends
 * "Authorization: Bearer $CRON_SECRET"; anyone else gets 401.
 * Sends every member a personal birthday greeting (email + in-app), once per day.
 * On the 1st of the month it also pairs coffee roulette; on Mondays it checks ORCID for new papers.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 16 || got.length !== want.length || !timingSafeEqual(got, want)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const admin = createAdminClient();
  const today = todayIST();
  const [y, m, d] = today.split("-").map(Number);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  // 29 Feb birthdays are celebrated on 28 Feb in non-leap years.
  const days = m === 2 && d === 28 && !leap ? [28, 29] : [d];

  const { data: rows, error } = await admin.from("profile_contacts")
    .select("profile_id, email, birth_day, profiles!inner(user_id, full_name, status, program, batch_year, pi_name)")
    .eq("birth_month", m).in("birth_day", days).eq("profiles.status", "verified");
  if (error) { console.error("[cron birthdays]", error.message); return NextResponse.json({ error: "query failed" }, { status: 500 }); }

  const site = siteUrl();
  let greeted = 0;
  for (const r of rows ?? []) {
    const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as
      { user_id: string; full_name: string; program: keyof typeof PROGRAMS; batch_year: number | null; pi_name: string | null };
    if (!p?.user_id) continue;

    // Idempotent: skip if already greeted today (cron retries).
    const { count } = await admin.from("notifications").select("id", { count: "exact", head: true })
      .eq("user_id", p.user_id).eq("kind", "birthday").gte("created_at", `${today}T00:00:00+05:30`);
    if (count) continue;

    await admin.from("notifications").insert({ user_id: p.user_id, kind: "birthday" });
    greeted++;

    if (r.email) {
      const first = p.full_name.split(" ")[0];
      const roots = [p.batch_year && `the ${p.batch_year} batch`, p.pi_name && `the ${p.pi_name} lab`].filter(Boolean).join(" and ");
      await sendEmail({
        to: r.email,
        subject: `Happy birthday, ${first}! 🎂`,
        content: {
          theme: "celebrate", icon: "🎂", heading: `Happy birthday, ${first}!`,
          preheader: "Wishing you a wonderful day from your RGCB family",
          greeting: `Dear ${first},`,
          paragraphs: [
            "Wishing you a wonderful birthday from your RGCB family!",
            ...(roots ? [`Everyone from ${roots}, and every corner of the RGCB network, is celebrating you today.`] : []),
            "Have a great year ahead, in the lab and beyond. 🧬",
          ],
          cta: { label: "See your birthday wishes", url: `${site}/members/${r.profile_id}` },
          note: "Your friends can leave wishes on your wall today.",
          reason: `${PROGRAMS[p.program] ?? "Member"} · You can hide your birthday on your profile at any time.`,
        },
      });
    }
  }
  const weekday = new Date(`${today}T12:00:00+05:30`).getUTCDay();
  const coffeePairs = d === 1 ? await pairCoffee(admin, today).catch((e) => { console.error("[cron coffee]", e); return -1; }) : 0;
  const paperAlerts = weekday === 1 ? await orcidAlerts(admin).catch((e) => { console.error("[cron orcid]", e); return -1; }) : 0;
  // Timed suspensions that have ended: restore access.
  const { data: lifted } = await admin.rpc("lift_expired_suspensions");
  return NextResponse.json({ date: today, birthdays: rows?.length ?? 0, greeted, coffeePairs, paperAlerts, suspensionsLifted: lifted ?? 0 });
}
