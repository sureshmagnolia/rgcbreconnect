import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { loadUnits, otherNames, UNIT_KIND } from "@/lib/units";

export const metadata = { title: "Departments & facilities" };

export default async function UnitsPage() {
  const { supabase } = await requireVerified();
  const units = await loadUnits(supabase);
  // How many members each unit has (main role or an extra role).
  const [{ data: a }, { data: b }] = await Promise.all([
    supabase.from("profiles").select("id, unit_id").not("unit_id", "is", null).eq("status", "verified"),
    supabase.from("profile_stints").select("profile_id, unit_id").not("unit_id", "is", null),
  ]);
  const people = new Map<string, Set<string>>();
  for (const r of [...(a ?? []).map((x) => ({ u: x.unit_id, p: x.id })), ...(b ?? []).map((x) => ({ u: x.unit_id, p: x.profile_id }))]) {
    if (!people.has(r.u)) people.set(r.u, new Set());
    people.get(r.u)!.add(r.p);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">🏛️ Departments & facilities</h1>
        <p className="text-stone-600">
          The people who kept RGCB running, across every name each place has had. Find colleagues from your years.
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {units.map((u) => {
          const n = people.get(u.id)?.size ?? 0, former = otherNames(u);
          return (
            <li key={u.id}>
              <Link href={`/units/${u.id}`} className="card block h-full hover:border-brand-500">
                <div className="flex items-start justify-between gap-2">
                  <b>{u.name}</b>
                  <span className="chip shrink-0 bg-stone-100 text-stone-600">{UNIT_KIND[u.kind]}</span>
                </div>
                {former.length > 0 && <p className="text-xs text-stone-500">Formerly {former.join(", ")}</p>}
                {u.closed_year && <p className="text-xs text-stone-500">Until {u.closed_year}</p>}
                <p className="mt-2 text-sm text-stone-600">{n ? `${n} ${n === 1 ? "member" : "members"} on ReConnect` : "No one yet: invite a colleague"}</p>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-stone-500">
        Missing a department, or know an old name? Add it on your profile (“Department, facility or section”) and a moderator will add it here.
      </p>
    </div>
  );
}
