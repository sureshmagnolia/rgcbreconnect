import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loadUnits, UNIT_KIND, type Unit } from "@/lib/units";
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import {
  adminAddUnit, adminAddUnitName, adminMergeUnits, adminRemoveUnitName, adminRenameUnit, adminResolveUnitText, adminUpdateUnit,
} from "@/app/admin-actions";

type Typed = { name: string; people: number; from_year: number | null; to_year: number | null };

const KindSelect = ({ d }: { d?: string }) => (
  <select name="kind" defaultValue={d ?? "department"} className="input w-auto py-1 text-sm" aria-label="Type">
    {Object.entries(UNIT_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
  </select>
);
const Year = ({ name, label, d }: { name: string; label: string; d?: number | null }) => (
  <input name={name} type="number" min={1980} max={2100} defaultValue={d ?? ""} placeholder={label} aria-label={label}
    className="input w-24 py-1 text-sm" />
);

/** Moderators: departments, facilities and sections. Names change over time, so nothing is ever renamed away. */
export async function UnitsAdmin() {
  const supabase = await createClient();
  const [units, { data: queue }] = await Promise.all([loadUnits(supabase), supabase.rpc("unit_text_queue")]);
  const typed = (queue ?? []) as Typed[];

  return (
    <div className="space-y-6">
      <section className="card space-y-3">
        <h2 className="font-semibold">Names members typed {typed.length > 0 && <span className="chip bg-amber-100 text-amber-800">{typed.length} to sort</span>}</h2>
        <p className="text-sm text-stone-600">
          When someone types a department that isn&apos;t listed, it waits here. Link it to the unit it really is (it becomes one of
          that unit&apos;s names, so others find it too), or add it as a new unit. The years show when those people were there.
        </p>
        {typed.length === 0 ? <p className="text-sm text-stone-500">Nothing waiting.</p> : (
          <ul className="divide-y divide-stone-100">
            {typed.map((t) => (
              <li key={t.name} className="py-3">
                <form action={adminResolveUnitText} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="txt" value={t.name} />
                  <b className="mr-1">“{t.name}”</b>
                  <span className="text-stone-500">{t.people} {t.people === 1 ? "person" : "people"}{t.from_year ? `, ${t.from_year}–${t.to_year ?? ""}` : ""}</span>
                  <span className="text-stone-400">→</span>
                  <select name="target" required defaultValue="" className="input w-auto py-1 text-sm" aria-label="Where it belongs">
                    <option value="" disabled>Same as…</option>
                    <option value="new">➕ A new unit with this name</option>
                    {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                  <KindSelect />
                  <Year name="from" label="Name from" d={t.from_year} /><Year name="to" label="Name until" d={t.to_year} />
                  <ConfirmButton className="btn py-1 text-sm" icon="🔗" title={`Link “${t.name}”?`}
                    message="Everyone who typed this name is linked, and the name is kept in that unit's history." confirmLabel="Link">Link</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Add a department, facility or section</h2>
        <form action={adminAddUnit} className="flex flex-wrap items-center gap-2">
          <input name="name" required minLength={2} maxLength={120} className="input max-w-72 py-1 text-sm" placeholder="Name" aria-label="Name" />
          <KindSelect />
          <Year name="since" label="Since (year)" />
          <button className="btn py-1 text-sm">Add</button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">All units <span className="font-normal text-stone-500">· {units.length}</span></h2>
        {units.map((u) => <UnitRow key={u.id} u={u} units={units} />)}
      </section>
    </div>
  );
}

function UnitRow({ u, units }: { u: Unit; units: Unit[] }) {
  return (
    <details className="card">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2">
        <b>{u.name}</b>
        <span className="chip bg-stone-100 text-stone-600">{UNIT_KIND[u.kind]}</span>
        {u.closed_year && <span className="chip">until {u.closed_year}</span>}
        {u.unit_names.length > 1 && <span className="text-xs text-stone-500">{u.unit_names.length} names</span>}
        <Link href={`/units/${u.id}`} className="ml-auto text-xs text-brand-700">Open page →</Link>
      </summary>
      <div className="mt-4 space-y-5 text-sm">
        <div>
          <h3 className="label">Name history</h3>
          <ul className="space-y-1">
            {u.unit_names.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2">
                <span className={n.name === u.name ? "font-semibold" : ""}>{n.name}</span>
                <span className="text-stone-500">{n.from_year ?? "…"}–{n.to_year ?? (n.name === u.name ? "now" : "…")}</span>
                {n.name !== u.name && (
                  <form action={adminRemoveUnitName}><input type="hidden" name="nid" value={n.id} />
                    <ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tone="danger" title={`Remove the name “${n.name}”?`}
                      message="Members who knew it by this name won't find it under it any more. People stay linked." confirmLabel="Remove name">remove</ConfirmButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </div>

        <form action={adminRenameUnit} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="uid" value={u.id} />
          <span className="w-full font-medium">Renamed? <span className="font-normal text-stone-500">The old name is kept for people from earlier years.</span></span>
          <input name="name" required minLength={2} maxLength={120} className="input max-w-64 py-1 text-sm" placeholder="New name" aria-label="New name" />
          <Year name="since" label="From year" />
          <ConfirmButton className="btn py-1 text-sm" icon="✏️" title={`Rename ${u.name}?`}
            message="The current name moves into the history. Members from earlier years still see the name from their time." confirmLabel="Rename">Rename</ConfirmButton>
        </form>

        <form action={adminAddUnitName} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="uid" value={u.id} />
          <span className="w-full font-medium">Add an earlier name</span>
          <input name="name" required minLength={2} maxLength={120} className="input max-w-64 py-1 text-sm" placeholder="Earlier name" aria-label="Earlier name" />
          <Year name="from" label="From" /><Year name="to" label="Until" />
          <button className="btn-ghost py-1 text-sm">Add name</button>
        </form>

        <form action={adminUpdateUnit} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="uid" value={u.id} />
          <span className="w-full font-medium">Details</span>
          <KindSelect d={u.kind} />
          <input name="description" maxLength={1000} defaultValue={u.description ?? ""} className="input max-w-80 py-1 text-sm" placeholder="Short description (optional)" aria-label="Description" />
          <Year name="closed" label="Closed in" d={u.closed_year} />
          <button className="btn-ghost py-1 text-sm">Save</button>
        </form>

        <form action={adminMergeUnits} className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
          <input type="hidden" name="uid" value={u.id} />
          <span className="w-full font-medium">Merge <span className="font-normal text-stone-500">(a duplicate, or two that became one)</span></span>
          <select name="into" required defaultValue="" className="input w-auto py-1 text-sm" aria-label="Merge into">
            <option value="" disabled>Merge into…</option>
            {units.filter((x) => x.id !== u.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <ConfirmButton className="btn-ghost py-1 text-sm text-red-700" tone="warning" icon="🔀" title={`Merge ${u.name}?`}
            message="Everyone linked to it, and all its names, move to the unit you chose. This unit then disappears." confirmLabel="Merge">Merge</ConfirmButton>
        </form>
        <p className="text-xs text-stone-500">Split into two? Add the new unit, then members choose theirs on their profile.</p>
      </div>
    </details>
  );
}
