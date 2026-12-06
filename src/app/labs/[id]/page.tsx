import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import type { Profile } from "@/lib/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type M = Pick<Profile, "id" | "full_name" | "avatar" | "program" | "batch_year" | "end_year" | "current_position" | "current_org" | "city" | "country">;

export default async function LabFamily({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile: me } = await requireVerified();
  const { data: s } = await supabase.from("scientists").select("*").eq("id", id).maybeSingle();
  if (!s) notFound();
  const cols = "id, full_name, avatar, program, batch_year, end_year, current_position, current_org, city, country";
  const [{ data: rows }, { data: head }] = await Promise.all([
    supabase.from("profiles").select(cols).eq("scientist_id", id).eq("status", "verified")
      .order("batch_year", { nullsFirst: false }).order("full_name"),
    s.profile_id ? supabase.from("profiles").select(cols).eq("id", s.profile_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const members = ((rows ?? []) as M[]).filter((m) => m.id !== s.profile_id);
  const byYear = new Map<string, M[]>();
  for (const m of members) {
    const k = m.batch_year ? String(m.batch_year) : "Year not given";
    byYear.set(k, [...(byYear.get(k) ?? []), m]);
  }
  const countries = new Set(members.map((m) => m.country).filter(Boolean)).size;
  const mine = me?.scientist_id === id;
  const h = head as M | null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/labs" className="text-sm text-stone-500 hover:text-brand-700">← All lab families</Link>
      <header className="card text-center">
        <p className="text-4xl">🌳</p>
        <h1 className="mt-1 text-2xl font-bold">{s.full_name} lab family</h1>
        <p className="text-sm text-stone-600">
          {[s.designation, s.division, s.is_current ? "Current RGCB scientist" : "Former RGCB scientist"].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-3 text-sm"><b>{members.length}</b> {members.length === 1 ? "member" : "members"} on ReConnect{countries > 1 ? ` across ${countries} countries` : ""}</p>
        {mine && <p className="mt-2 chip-brand">🏡 This is your lab family</p>}
        {h && (
          <Link href={`/members/${h.id}`} className="mx-auto mt-4 flex w-fit items-center gap-3 rounded-full bg-brand-50 py-1.5 pl-1.5 pr-4 hover:bg-brand-100">
            <Avatar src={h.avatar} name={h.full_name} size={40} />
            <span className="text-left text-sm"><b>{h.full_name}</b><span className="block text-xs text-stone-600">PI · on ReConnect</span></span>
          </Link>
        )}
      </header>

      {members.length === 0 ? (
        <p className="card text-center text-stone-600">No one from this lab has joined yet. Know someone? Send them the link to ReConnect!</p>
      ) : (
        <ol className="relative space-y-6 border-l-2 border-brand-100 pl-6">
          {[...byYear.entries()].map(([year, ms]) => (
            <li key={year}>
              <span className="absolute -left-[9px] mt-1 h-4 w-4 rounded-full border-2 border-white bg-brand-500" aria-hidden />
              <h2 className="text-sm font-bold text-brand-700">{year === "Year not given" ? year : `Joined ${year}`}</h2>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {ms.map((m) => (
                  <li key={m.id}>
                    <Link href={`/members/${m.id}`} className={`card flex items-center gap-3 p-3 hover:border-brand-500 ${m.id === me?.id ? "ring-2 ring-brand-500" : ""}`}>
                      <Avatar src={m.avatar} name={m.full_name} size={40} />
                      <span className="min-w-0 text-sm">
                        <b className="block truncate">{m.full_name}{m.id === me?.id ? " (you)" : ""}</b>
                        <span className="block truncate text-xs text-stone-500">
                          {PROGRAMS[m.program]}{m.end_year ? ` · until ${m.end_year}` : ""}
                        </span>
                        {(m.current_org || m.city) && (
                          <span className="block truncate text-xs text-stone-500">Now: {[m.current_org, m.city, m.country].filter(Boolean).join(", ")}</span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
