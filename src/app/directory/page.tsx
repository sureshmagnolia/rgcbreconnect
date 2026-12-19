import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { PROGRAMS, ROLE_GROUPS } from "@/lib/constants";
import { ProfileCard } from "@/components/ProfileCard";
import type { Profile } from "@/lib/types";
import { loadScientists } from "@/lib/scientists";
import { loadUnits } from "@/lib/units";

export const metadata = { title: "Directory" };
const PAGE = 30;

type SP = Record<string, string | undefined>;

export default async function Directory({ searchParams }: { searchParams: Promise<SP> }) {
  const raw = await searchParams;
  // Cap every filter's length; values are passed to PostgREST as parameters, never as SQL.
  const sp: SP = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v!.slice(0, 100)]),
  );
  const { supabase } = await requireVerified();
  const page = Math.max(1, Number(sp.page) || 1);

  let query = supabase.from("profiles").select("*", { count: "exact" });
  if (sp.q) query = query.textSearch("search", sp.q, { type: "websearch", config: "english" });
  // Role: a whole group ("g:staff") or one role. Neutral groups, no ranking.
  const group = sp.program?.startsWith("g:") ? ROLE_GROUPS.find((g) => `g:${g.key}` === sp.program) : undefined;
  if (group) query = query.in("program", group.roles);
  else if (sp.program && sp.program in PROGRAMS) query = query.eq("program", sp.program);
  const units = await loadUnits(supabase);
  if (sp.unit && units.some((u) => u.id === sp.unit)) query = query.eq("unit_id", sp.unit);
  // Division is free text (new divisions appear over time), so match any part of it.
  const division = sp.division?.replace(/[%_\\]/g, "").trim();
  if (division) query = query.ilike("division", `%${division}%`);
  // "Dr. Ruby John Anto" should also find profiles that typed "Ruby John Anto".
  const pi = sp.pi?.replace(/^\s*((professor|prof|dr)\.?\s+)+/i, "").replace(/[%_\\]/g, "").trim();
  if (pi) query = query.ilike("pi_name", `%${pi}%`);
  const scientists = await loadScientists(supabase);
  if (sp.batch && /^\d{4}$/.test(sp.batch)) query = query.eq("batch_year", Number(sp.batch));
  if (sp.country) query = query.ilike("country", sp.country);
  if (sp.city) query = query.ilike("city", `%${sp.city}%`);
  if (sp.refer) query = query.eq("can_refer", true);
  if (sp.mentor) query = query.eq("mentor_applications", true);
  if (sp.relocation) query = query.contains("mentor_relocation", [sp.relocation.replace(/[{}",\\]/g, "")]);
  if (!sp.roster) query = query.eq("status", "verified");

  const { data, count, error } = await query
    .order("status", { ascending: false })
    .order("full_name")
    .range((page - 1) * PAGE, page * PAGE - 1);
  const people = (data ?? []) as Profile[];

  // Facet values for the country filter
  const { data: countryRows } = await supabase.from("profiles").select("country")
    .eq("status", "verified").not("country", "is", null);
  const countries = [...new Set((countryRows ?? []).map((r) => r.country as string))].sort();

  const qs = (patch: SP) => {
    const u = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/directory?${u}`;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <aside>
        <form className="card space-y-4 lg:sticky lg:top-4">
          <div>
            <label className="label" htmlFor="q">Search</label>
            <input id="q" name="q" defaultValue={sp.q} className="input" placeholder="CRISPR, zebrafish, Boston…" />
          </div>
          <div>
            <label className="label" htmlFor="pi">PI / Lab</label>
            <input id="pi" name="pi" defaultValue={sp.pi} className="input" list="pi-list" placeholder="Type to search scientists" />
            <datalist id="pi-list">{scientists.map((s) => <option key={s.id} value={s.full_name}>{s.is_current ? "Current" : "Former"}</option>)}</datalist>
          </div>
          <div>
            <label className="label" htmlFor="program">Role at RGCB</label>
            <select id="program" name="program" defaultValue={sp.program ?? ""} className="input">
              <option value="">Anyone</option>
              {ROLE_GROUPS.map((g) => (
                <optgroup key={g.key} label={g.label}>
                  {g.roles.length > 1 && <option value={`g:${g.key}`}>All {g.label.toLowerCase()}</option>}
                  {g.roles.map((r) => <option key={r} value={r}>{r === "faculty" ? "Scientists (current and former)" : PROGRAMS[r]}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="unit">Department or facility</label>
            <select id="unit" name="unit" defaultValue={sp.unit ?? ""} className="input">
              <option value="">Any</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="division">Division</label>
            <input id="division" name="division" defaultValue={sp.division} className="input" placeholder="e.g. Cancer" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label" htmlFor="batch">Batch</label>
              <input id="batch" name="batch" type="number" defaultValue={sp.batch} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="city">City</label>
              <input id="city" name="city" defaultValue={sp.city} className="input" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="country">Country</label>
            <select id="country" name="country" defaultValue={sp.country ?? ""} className="input">
              <option value="">Any</option>
              {countries.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="relocation">Can advise on moving to</label>
            <input id="relocation" name="relocation" defaultValue={sp.relocation} className="input" placeholder="Germany" />
          </div>
          <fieldset className="space-y-1.5 text-sm">
            {[["refer", "Can give referrals"], ["mentor", "Reviews SOPs / applications"], ["roster", "Include not-yet-joined roster"]].map(([k, l]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" name={k} value="1" defaultChecked={!!sp[k]} /> {l}
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <button className="btn flex-1">Filter</button>
            <Link href="/directory" className="btn-ghost">Reset</Link>
          </div>
        </form>
      </aside>

      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <h1 className="text-2xl font-bold">Alumni directory</h1>
          <span className="text-sm text-stone-500">{count ?? 0} people</span>
        </div>
        {error && <p className="text-sm text-red-600">That search couldn&apos;t be run. Try simpler words.</p>}
        {people.length === 0 ? (
          <p className="card text-stone-500">No one matches these filters yet.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {people.map((p) => <ProfileCard key={p.id} p={p} />)}
          </div>
        )}
        {(count ?? 0) > PAGE && (
          <div className="mt-6 flex justify-center gap-3 text-sm">
            {page > 1 && <Link className="btn-ghost" href={qs({ page: String(page - 1) })}>← Previous</Link>}
            <span className="self-center text-stone-500">Page {page} of {Math.ceil((count ?? 0) / PAGE)}</span>
            {page * PAGE < (count ?? 0) && <Link className="btn-ghost" href={qs({ page: String(page + 1) })}>Next →</Link>}
          </div>
        )}
      </section>
    </div>
  );
}
