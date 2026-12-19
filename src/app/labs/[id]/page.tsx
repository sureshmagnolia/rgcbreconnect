import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { roleGroup } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import { byYear, mergeMembers, PERSON_COLS, PersonTile, type Person } from "@/components/PersonTile";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function LabFamily({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile: me } = await requireVerified();
  const { data: s } = await supabase.from("scientists").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();
  const [{ data: rows }, { data: extra }, { data: head }] = await Promise.all([
    supabase.from("profiles").select(PERSON_COLS).eq("scientist_id", id).eq("status", "verified")
      .order("batch_year", { nullsFirst: false }).order("full_name"),
    // People who were in this lab in another role (e.g. an MSc project here, PhD elsewhere).
    supabase.from("profile_stints").select(`role, start_year, end_year, profiles!inner(${PERSON_COLS}, status)`)
      .eq("scientist_id", id).eq("profiles.status", "verified"),
    s.profile_id ? supabase.from("profiles").select(PERSON_COLS).eq("id", s.profile_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const all = mergeMembers((rows ?? []) as Person[], (extra ?? []) as never).filter((m) => m.id !== s.profile_id);
  // Technical and other staff who worked in the lab are its "lab team", shown alongside the students.
  const team = all.filter((m) => roleGroup(m.role) === "staff");
  const members = all.filter((m) => roleGroup(m.role) !== "staff");
  const countries = new Set(all.map((m) => m.country).filter(Boolean)).size;
  const mine = me?.scientist_id === id;
  const h = head as Person | null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/labs" className="text-sm text-stone-500 hover:text-brand-700">← All lab families</Link>
      <header className="card text-center">
        <p className="text-4xl">🌳</p>
        <h1 className="mt-1 text-2xl font-bold">{s.full_name} lab family</h1>
        <p className="text-sm text-stone-600">
          {[s.designation, s.division, s.is_current ? "Current RGCB scientist" : "Former RGCB scientist"].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-3 text-sm"><b>{new Set(all.map((m) => m.id)).size}</b> {all.length === 1 ? "member" : "members"} on ReConnect{countries > 1 ? ` across ${countries} countries` : ""}</p>
        {mine && <p className="mt-2 chip-brand">🏡 This is your lab family</p>}
        {h && (
          <Link href={`/members/${h.id}`} className="mx-auto mt-4 flex w-fit items-center gap-3 rounded-full bg-brand-50 py-1.5 pl-1.5 pr-4 hover:bg-brand-100">
            <Avatar src={h.avatar} name={h.full_name} size={40} />
            <span className="text-left text-sm"><b>{h.full_name}</b><span className="block text-xs text-stone-600">PI · on ReConnect</span></span>
          </Link>
        )}
      </header>

      {all.length === 0 ? (
        <p className="card text-center text-stone-600">No one from this lab has joined yet. Know someone? Send them the link to ReConnect!</p>
      ) : members.length > 0 && (
        <ol className="relative space-y-6 border-l-2 border-brand-100 pl-6">
          {byYear(members).map(([year, ms]) => (
            <li key={year}>
              <span className="absolute -left-[9px] mt-1 h-4 w-4 rounded-full border-2 border-white bg-brand-500" aria-hidden />
              <h2 className="text-sm font-bold text-brand-700">{year === "Year not given" ? year : `Joined ${year}`}</h2>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {ms.map((m) => <li key={`${m.id}-${m.role}`}><PersonTile m={m} me={me?.id} /></li>)}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {team.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">🔧 Lab team</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {team.map((m) => <li key={`${m.id}-${m.role}`}><PersonTile m={m} me={me?.id} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
