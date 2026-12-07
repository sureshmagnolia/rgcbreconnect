import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Avatar } from "@/components/Avatar";
import { BADGES, EVENT_KINDS, todayIST } from "@/lib/constants";
import type { Profile } from "@/lib/types";

type Person = { id: string; full_name: string; avatar: string | null };
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** Everything community-related on the home page, loaded in one parallel batch. */
export async function loadCommunity(supabase: SupabaseClient, profile: Profile | null) {
  const today = todayIST();
  const monthStart = `${today.slice(0, 7)}-01T00:00:00+05:30`;
  const [spot, coffee, quiz, events, trips, bioart, badges, poll] = await Promise.all([
    supabase.from("spotlights").select("id, title, created_at, profiles(id, full_name, avatar)").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    profile ? supabase.rpc("my_coffee_match") : Promise.resolve({ data: [] }),
    supabase.rpc("list_quizzes", { max: 3 }),
    supabase.from("events").select("id, title, kind, starts_at, location").gte("starts_at", new Date(Date.now() - 3 * 3600e3).toISOString())
      .order("starts_at").limit(3),
    supabase.from("trips").select("id, city, starts_on, ends_on").gte("ends_on", today).order("starts_on").limit(20),
    supabase.rpc("top_bioart", { since: monthStart }),
    profile ? supabase.rpc("member_badges", { pid: profile.id }) : Promise.resolve({ data: [] }),
    supabase.rpc("list_polls", { max: 5 }),
  ]);
  const quizzes = (quiz.data ?? []) as { id: string; question: string; closed: boolean; my_choice: number | null }[];
  const allTrips = (trips.data ?? []) as { id: string; city: string; starts_on: string; ends_on: string }[];
  const myCity = profile?.city?.trim().toLowerCase();
  return {
    spotlight: spot.data as { id: string; title: string; profiles: Person | Person[] | null } | null,
    coffee: ((coffee.data ?? []) as { round: string; profile_id: string; full_name: string; avatar: string | null; current_org: string | null; city: string | null }[])[0] ?? null,
    quiz: quizzes.find((q) => !q.closed) ?? null,
    poll: ((poll.data ?? []) as { id: string; question: string; closed: boolean; total: number; my_choice: string | null }[])
      .find((p) => !p.closed) ?? null,
    events: (events.data ?? []) as { id: string; title: string; kind: string; starts_at: string; location: string | null }[],
    visitors: myCity ? allTrips.filter((t) => t.city.trim().toLowerCase() === myCity) : [],
    tripCount: allTrips.length,
    bioart: ((bioart.data ?? []) as { post_id: string; reactions: number }[])[0] ?? null,
    badges: (badges.data ?? []) as string[],
    thisMonth: today.slice(0, 7),
  };
}

const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export function CommunityBoxes({ c }: { c: Awaited<ReturnType<typeof loadCommunity>> }) {
  const star = one(c.spotlight?.profiles);
  return (
    <>
      {c.spotlight && star && (
        <Link href="/community/spotlight" className="card block bg-gradient-to-br from-amber-50 to-white hover:border-amber-300">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">🌟 Alumnus of the month</p>
          <div className="mt-2 flex items-center gap-3">
            <Avatar src={star.avatar} name={star.full_name} size={44} />
            <span className="text-sm"><b>{star.full_name}</b><span className="block text-stone-600">{c.spotlight.title}</span></span>
          </div>
        </Link>
      )}

      {c.coffee && c.coffee.round.startsWith(c.thisMonth) && (
        <Link href={`/members/${c.coffee.profile_id}`} className="card block hover:border-brand-500">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">☕ Your coffee match this month</p>
          <div className="mt-2 flex items-center gap-3">
            <Avatar src={c.coffee.avatar} name={c.coffee.full_name} size={44} />
            <span className="text-sm"><b>{c.coffee.full_name}</b>
              <span className="block text-stone-600">{[c.coffee.current_org, c.coffee.city].filter(Boolean).join(" · ") || "Say hello and fix a time!"}</span></span>
          </div>
        </Link>
      )}

      {c.visitors.length > 0 && (
        <Link href="/community/town" className="card block bg-sky-50 hover:border-sky-300">
          <p className="text-sm">✈️ <b>{c.visitors.length} {c.visitors.length === 1 ? "alum is" : "alumni are"} visiting your city</b> soon. Meet up?</p>
        </Link>
      )}

      {c.poll && (
        <Link href={`/community/polls#${c.poll.id}`} className="card block border-brand-300 hover:border-brand-500">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">🗳️ Poll: have your say</p>
          <p className="mt-1 text-sm font-medium">{c.poll.question}</p>
          <p className="mt-1 text-xs text-stone-500">
            {c.poll.my_choice ? "✓ You've voted. See results →" : "Vote now: openly or secretly →"} · {c.poll.total} {c.poll.total === 1 ? "vote" : "votes"}
          </p>
        </Link>
      )}
      {c.quiz && (
        <Link href="/community/quiz" className="card block hover:border-brand-500">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">🧠 This week&apos;s quiz</p>
          <p className="mt-1 text-sm font-medium">{c.quiz.question}</p>
          <p className="mt-1 text-xs text-stone-500">{c.quiz.my_choice ? "✓ You've answered. Results when it closes." : "Answer in 10 seconds →"}</p>
        </Link>
      )}

      {c.events.length > 0 && (
        <section className="card">
          <h2 className="mb-2 font-semibold"><Link href="/community/events" className="hover:text-brand-700">📅 Coming up →</Link></h2>
          <ul className="space-y-2 text-sm">
            {c.events.map((e) => (
              <li key={e.id}>
                <Link href={`/community/events#${e.id}`} className="font-medium hover:text-brand-700">{e.title}</Link>
                <p className="text-xs text-stone-500">{EVENT_KINDS[e.kind] ?? "📅"} · {when(e.starts_at)}{e.location ? ` · ${e.location}` : ""}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.bioart && (
        <Link href={`/posts/${c.bioart.post_id}`} className="card block hover:border-brand-500">
          <p className="text-sm">🎨 <b>Bio-art of the month</b> is leading with {c.bioart.reactions} reactions. See it →</p>
        </Link>
      )}

      {c.badges.length > 0 && (
        <section className="card">
          <h2 className="mb-2 font-semibold">Your badges</h2>
          <div className="flex flex-wrap gap-1.5">
            {c.badges.map((b) => BADGES[b] && <span key={b} className="chip bg-amber-50 text-amber-800 ring-1 ring-amber-200" title={BADGES[b].how}>{BADGES[b].icon} {BADGES[b].label}</span>)}
          </div>
        </section>
      )}

      <Link href="/community" className="card block bg-brand-50 text-sm hover:bg-brand-100">
        🎪 <b>Community</b>: lab families, batches, events, quiz, coffee roulette{c.tripCount ? `, ${c.tripCount} trips` : ""} →
      </Link>
    </>
  );
}
