import Link from "next/link";
import { CommunityBoxes, loadCommunity } from "./community";
import { requireVerified } from "@/lib/auth";
import { loadFeed } from "@/lib/feed";
import { PROGRAMS, todayIST } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import { Greeting } from "@/components/Greeting";
import { Composer } from "@/components/feed/Composer";
import { PostCard } from "@/components/feed/PostCard";
import type { Opportunity, PendingApplication, Profile } from "@/lib/types";

export const metadata = { title: "Home" };

type Bday = { profile_id: string; user_id: string; full_name: string; avatar: string | null;
  program: Profile["program"]; batch_year: number | null; pi_name: string | null; days_away: number };
type Mini = Pick<Profile, "id" | "full_name" | "avatar" | "program" | "batch_year" | "city" | "country" | "current_org">;
const MINI = "id, full_name, avatar, program, batch_year, city, country, current_org";

export default async function Home({ searchParams }: { searchParams: Promise<{ wish?: string }> }) {
  const { wish } = await searchParams;
  const { supabase, user, profile, isAdmin } = await requireVerified();
  const today = todayIST();
  const year = Number(today.slice(0, 4));

  const communityP = loadCommunity(supabase, profile);
  const [feed, { data: bdays }, { data: contact }, { data: apps }, { data: board }, { data: recent }, { data: opps }] = await Promise.all([
    loadFeed(supabase, user.id, { limit: 20 }),
    supabase.rpc("upcoming_birthdays", { today, days: 7 }),
    profile ? supabase.from("profile_contacts").select("birth_day, birth_month").eq("profile_id", profile.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.rpc("pending_applications"),
    supabase.rpc("batch_leaderboard"),
    supabase.from("profiles").select(MINI).eq("status", "verified").order("created_at", { ascending: false }).limit(6),
    supabase.from("opportunities").select("*").eq("is_open", true).order("created_at", { ascending: false }).limit(20),
  ]);

  // People who matter to *me*: lab family, batchmates, people nearby.
  const exclude = profile?.id ?? "00000000-0000-0000-0000-000000000000";
  // A guide's own lab (any member linked to a scientist entry, e.g. a former student who is now a scientist).
  const { data: myLab } = profile
    ? await supabase.from("scientists").select("id, full_name").eq("profile_id", profile.id).maybeSingle()
    : { data: null };
  const studentOf = profile?.scientist_id && profile.scientist_id !== myLab?.id ? profile.scientist_id : null;
  const [{ data: lab }, { data: batch }, { data: near }, { data: students }] = await Promise.all([
    studentOf
      ? supabase.from("profiles").select(MINI).eq("status", "verified").neq("id", exclude).eq("scientist_id", studentOf).limit(12)
      : !myLab && (profile?.pi_name || profile?.program === "faculty")
        ? supabase.from("profiles").select(MINI).eq("status", "verified").neq("id", exclude)
            .ilike("pi_name", profile!.program === "faculty" ? profile!.full_name : profile!.pi_name!).limit(12)
        : Promise.resolve({ data: [] }),
    profile?.batch_year
      ? supabase.from("profiles").select(MINI, { count: "exact" }).eq("status", "verified").eq("batch_year", profile.batch_year).neq("id", exclude).limit(12)
      : Promise.resolve({ data: [] }),
    profile?.city || profile?.country
      ? supabase.from("profiles").select(MINI).eq("status", "verified").neq("id", exclude)
          .ilike(profile.city ? "city" : "country", (profile.city ?? profile.country)!).limit(8)
      : Promise.resolve({ data: [] }),
    myLab
      ? supabase.from("profiles").select(MINI).eq("status", "verified").neq("id", exclude).eq("scientist_id", myLab.id).limit(12)
      : Promise.resolve({ data: [] }),
  ]);

  const birthdays = ((bdays ?? []) as Bday[]).filter((b) => b.user_id !== user.id);
  const community = await communityP;
  const myBirthdayToday = (() => {
    if (!contact?.birth_month) return false;
    const [, m, d] = today.split("-").map(Number);
    const leapless = contact.birth_month === 2 && contact.birth_day === 29 && m === 2 && d === 28 && !(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0));
    return (contact.birth_month === m && contact.birth_day === d) || leapless;
  })();
  const myWishes = myBirthdayToday && profile
    ? (await supabase.from("posts").select("id", { count: "exact", head: true }).eq("about_profile", profile.id).eq("kind", "wish").gte("created_at", `${today}T00:00:00+05:30`)).count ?? 0
    : 0;
  const yearsSince = profile?.batch_year ? year - profile.batch_year : 0;
  const milestone = yearsSince > 0 && yearsSince % 5 === 0;

  const waiting = (apps ?? []) as PendingApplication[];
  const mine = waiting.filter((a) => a.names_me_as_supervisor ||
    (profile?.pi_name && a.pi_name?.toLowerCase() === profile.pi_name.toLowerCase()) ||
    (profile?.batch_year && a.batch_year === profile.batch_year));

  const keywords = (profile?.keywords ?? []).map((k) => k.toLowerCase());
  const opportunities = ((opps ?? []) as Opportunity[])
    .map((o) => ({ o, score: keywords.filter((k) => `${o.title} ${o.description}`.toLowerCase().includes(k)).length + (o.country && o.country === profile?.country ? 1 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 3);

  const checks = profile ? [
    ["a photo", !!profile.avatar], ["your current position", !!(profile.current_position || profile.current_org)],
    ["your city", !!profile.city], ["research keywords", profile.keywords.length > 0], ["a short bio", !!profile.bio],
    ["your birthday", !!contact?.birth_month], ["your PI / lab", !!profile.pi_name],
  ] as const : [];
  const done = checks.filter(([, ok]) => ok).length;
  const pct = checks.length ? Math.round((done / checks.length) * 100) : 100;

  const wishTarget = wish ? birthdays.find((b) => b.profile_id === wish) : undefined;
  const boardRows = (board ?? []) as { batch_year: number; members: number }[];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        <header className="flex items-center gap-4">
          {profile && <Avatar src={profile.avatar} name={profile.full_name} size={56} />}
          <div>
            <h1 className="text-2xl font-bold"><Greeting name={profile?.full_name ?? "there"} /> 👋</h1>
            <p className="text-sm text-stone-600">
              {profile ? `${PROGRAMS[profile.program]}${profile.batch_year ? ` · Batch of ${profile.batch_year}` : ""}${profile.pi_name ? ` · ${profile.pi_name} lab` : ""}` : "Moderator"}
            </p>
          </div>
        </header>

        {!profile && isAdmin && (
          <Link href="/join" className="card flex items-center gap-3 border-brand-100 bg-brand-50 hover:bg-brand-100">
            <span className="text-2xl">🪪</span>
            <span className="flex-1 text-sm"><b>Create your alumni profile.</b> You&apos;re an admin without a member profile. Add one in a minute; it goes live straight away.</span>
            <span className="text-brand-700">→</span>
          </Link>
        )}

        {myBirthdayToday && (
          <div className="card bg-gradient-to-r from-amber-100 via-pink-50 to-brand-50 text-center">
            <p className="text-4xl">🎂🎉</p>
            <h2 className="mt-1 text-xl font-bold">Happy birthday, {profile!.full_name.split(" ")[0]}!</h2>
            <p className="text-sm text-stone-700">Your RGCB family is celebrating you today.
              {myWishes > 0 && <> <Link href={`/members/${profile!.id}`} className="font-semibold text-brand-700 underline">{myWishes} {myWishes === 1 ? "wish" : "wishes"} so far</Link></>}
            </p>
          </div>
        )}
        {milestone && !myBirthdayToday && (
          <div className="card bg-brand-50 text-sm">
            🎊 <b>{yearsSince} years</b> since you joined RGCB in {profile!.batch_year}. Share a throwback with your batch below!
          </div>
        )}

        {birthdays.length > 0 && (
          <section className="card">
            <h2 className="mb-3 font-semibold">🎂 Birthdays this week</h2>
            <ul className="space-y-2">
              {birthdays.map((b) => (
                <li key={b.profile_id} className="flex items-center gap-3">
                  <Avatar src={b.avatar} name={b.full_name} size={36} />
                  <div className="min-w-0 flex-1 text-sm">
                    <Link href={`/members/${b.profile_id}`} className="font-medium hover:text-brand-700">{b.full_name}</Link>
                    <p className="text-xs text-stone-500">
                      {b.days_away === 0 ? <b className="text-pink-600">Today! 🎉</b> : b.days_away === 1 ? "Tomorrow" : `In ${b.days_away} days`}
                      {b.batch_year ? ` · Batch ${b.batch_year}` : ""}{b.pi_name ? ` · ${b.pi_name} lab` : ""}
                    </p>
                  </div>
                  {b.days_away === 0 && <Link href={`/home?wish=${b.profile_id}#composer`} className="btn py-1 text-xs">Send wishes</Link>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {mine.length > 0 && (
          <Link href="/applications" className="card block border-amber-300 bg-amber-50 text-sm hover:border-amber-500">
            🤝 <b>{mine.map((a) => a.full_name.split(" ")[0]).slice(0, 3).join(", ")}</b>
            {mine.length > 3 ? ` and ${mine.length - 3} more` : ""} from your lab or batch {mine.length === 1 ? "is" : "are"} waiting for someone to vouch for them →
          </Link>
        )}

        {pct < 100 && (
          <Link href="/profile" className="card block text-sm hover:border-brand-500">
            <div className="flex items-center justify-between"><b>Your profile is {pct}% complete</b><span className="text-brand-700">Finish it →</span></div>
            <div className="mt-2 h-2 rounded-full bg-stone-200"><div className="h-2 rounded-full bg-brand-600" style={{ width: `${pct}%` }} /></div>
            <p className="mt-2 text-xs text-stone-500">Add {checks.filter(([, ok]) => !ok).map(([l]) => l).join(", ")}, so labmates can find and celebrate you.</p>
          </Link>
        )}

        {wishTarget
          ? <Composer key={wishTarget.profile_id} id="composer" kind="wish" about={{ id: wishTarget.profile_id, name: wishTarget.full_name }}
              placeholder={`Happy birthday, ${wishTarget.full_name.split(" ")[0]}! 🎂 …`} />
          : <Composer id="composer" />}

        {feed.length === 0
          ? <p className="card text-center text-stone-500">No posts yet. Be the first to share some news or a throwback! 🧬</p>
          : feed.map((p) => <PostCard key={p.id} post={p} me={user.id} isAdmin={isAdmin} />)}
      </div>

      <aside className="space-y-5">
        <CommunityBoxes c={community} />
        {myLab && (
          <PeopleBox title="🧑‍🔬 Your students" people={(students ?? []) as Mini[]} href={`/labs/${myLab.id}`}
            empty="None of your students have joined yet. Invite them: you can approve them yourself." />
        )}
        {(!myLab || studentOf) && (
          <PeopleBox title={!myLab && profile?.program === "faculty" ? "🌳 Your students" : "🌳 Your lab family"} people={(lab ?? []) as Mini[]}
            href={studentOf ? `/labs/${studentOf}` : undefined}
            empty={profile?.pi_name ? "No labmates have joined yet. Invite them!" : "Add your PI to your profile to see your lab family."} />
        )}
        <PeopleBox title={`🎓 Batch of ${profile?.batch_year ?? "…"}`} people={(batch ?? []) as Mini[]}
          empty="You're the first from your batch. Invite your batchmates!" />
        {(near ?? []).length > 0 && <PeopleBox title={`📍 Near you in ${profile?.city ?? profile?.country}`} people={(near ?? []) as Mini[]} />}

        {boardRows.length > 0 && (
          <section className="card">
            <h2 className="mb-2 font-semibold">🏆 Batch race</h2>
            <ol className="space-y-1 text-sm">
              {boardRows.slice(0, 6).map((r, i) => (
                <li key={r.batch_year} className={`flex justify-between rounded px-2 py-0.5 ${r.batch_year === profile?.batch_year ? "bg-brand-50 font-semibold" : ""}`}>
                  <span>{["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} Batch {r.batch_year}</span><span>{r.members}</span>
                </li>
              ))}
            </ol>
            {profile?.batch_year && !boardRows.slice(0, 6).some((r) => r.batch_year === profile.batch_year) && (
              <p className="mt-2 text-xs text-stone-500">Your batch isn&apos;t in the top 6 yet. Invite your batchmates!</p>
            )}
          </section>
        )}

        {opportunities.length > 0 && (
          <section className="card">
            <h2 className="mb-2 font-semibold">💼 Opportunities for you</h2>
            <ul className="space-y-2 text-sm">
              {opportunities.map(({ o, score }) => (
                <li key={o.id}>
                  <Link href="/opportunities" className="font-medium hover:text-brand-700">{o.title}</Link>
                  <p className="text-xs text-stone-500">{o.organization}{o.can_refer ? " · ★ referral" : ""}{score > 0 ? " · matches your interests" : ""}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <PeopleBox title="👋 Recently joined" people={((recent ?? []) as Mini[]).filter((p) => p.id !== profile?.id)} />
      </aside>
    </div>
  );
}

function PeopleBox({ title, people, empty, href }: { title: string; people: Mini[]; empty?: string; href?: string }) {
  if (!people.length && !empty) return null;
  return (
    <section className="card">
      <h2 className="mb-2 font-semibold">{href ? <Link href={href} className="hover:text-brand-700">{title} →</Link> : title}</h2>
      {people.length === 0 ? <p className="text-xs text-stone-500">{empty}</p> : (
        <ul className="space-y-2">
          {people.slice(0, 8).map((p) => (
            <li key={p.id}>
              <Link href={`/members/${p.id}`} className="flex items-center gap-2 text-sm hover:text-brand-700">
                <Avatar src={p.avatar} name={p.full_name} size={30} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.full_name}</span>
                  <span className="block truncate text-xs text-stone-500">{p.current_org ?? (p.batch_year ? `Batch ${p.batch_year}` : PROGRAMS[p.program])}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
