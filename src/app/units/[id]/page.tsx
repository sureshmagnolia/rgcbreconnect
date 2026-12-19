import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { loadUnits, UNIT_KIND } from "@/lib/units";
import { byYear, mergeMembers, PERSON_COLS, PersonTile, type Person } from "@/components/PersonTile";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function UnitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile: me } = await requireVerified();
  const u = (await loadUnits(supabase)).find((x) => x.id === id);
  if (!u) notFound();
  const [{ data: rows }, { data: extra }] = await Promise.all([
    supabase.from("profiles").select(PERSON_COLS).eq("unit_id", id).eq("status", "verified"),
    supabase.from("profile_stints").select(`role, start_year, end_year, profiles!inner(${PERSON_COLS}, status)`)
      .eq("unit_id", id).eq("profiles.status", "verified"),
  ]);
  const members = mergeMembers((rows ?? []) as Person[], (extra ?? []) as never);
  const history = u.unit_names.length > 1 ? u.unit_names : [];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/units" className="text-sm text-stone-500 hover:text-brand-700">← All departments & facilities</Link>
      <header className="card text-center">
        <p className="text-4xl">🏛️</p>
        <h1 className="mt-1 text-2xl font-bold">{u.name}</h1>
        <p className="text-sm text-stone-600">{UNIT_KIND[u.kind]}{u.closed_year ? ` · until ${u.closed_year}` : ""}</p>
        {u.description && <p className="mt-2 text-sm text-stone-700">{u.description}</p>}
        {history.length > 0 && (
          <ol className="mx-auto mt-4 flex max-w-md flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm">
            {history.map((n, i) => (
              <li key={n.id} className="flex items-center gap-2">
                {i > 0 && <span className="text-stone-300">→</span>}
                <span className={n.name === u.name ? "font-semibold text-brand-700" : "text-stone-600"}>
                  {n.name}{n.from_year || n.to_year ? <span className="text-xs text-stone-400"> ({n.from_year ?? "…"}–{n.to_year ?? ""})</span> : null}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-sm"><b>{new Set(members.map((m) => m.id)).size}</b> on ReConnect</p>
      </header>

      {members.length === 0 ? (
        <p className="card text-center text-stone-600">No one from here has joined yet. Know someone? Send them the link to ReConnect!</p>
      ) : (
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
    </div>
  );
}
