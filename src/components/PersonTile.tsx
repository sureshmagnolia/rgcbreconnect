import Link from "next/link";
import { roleLabel, withTitle } from "@/lib/constants";
import type { Profile, Program } from "@/lib/types";
import { Avatar } from "./Avatar";

export type Person = Pick<Profile, "id" | "full_name" | "avatar" | "program" | "batch_year" | "end_year"
  | "current_position" | "current_org" | "city" | "country"> & { title?: string | null };
/** A person as part of a lab or unit: the role and years they had THERE (from their profile or an extra role). */
export type Member = Person & { role: Program; from: number | null; to: number | null };

export const PERSON_COLS = "id, full_name, title, avatar, program, batch_year, end_year, current_position, current_org, city, country";

/** Card for one person in a lab family or a department. Same look for every role. */
export function PersonTile({ m, me }: { m: Member; me?: string | null }) {
  return (
    <Link href={`/members/${m.id}`} className={`card flex items-center gap-3 p-3 hover:border-brand-500 ${m.id === me ? "ring-2 ring-brand-500" : ""}`}>
      <Avatar src={m.avatar} name={m.full_name} size={40} />
      <span className="min-w-0 text-sm">
        <b className="block truncate">{withTitle(m.full_name, m.title)}{m.id === me ? " (you)" : ""}</b>
        <span className="block truncate text-xs text-stone-500">
          {roleLabel(m.role, m.to)}{m.to ? ` · until ${m.to}` : ""}
        </span>
        {(m.current_org || m.city) && (
          <span className="block truncate text-xs text-stone-500">Now: {[m.current_org, m.city, m.country].filter(Boolean).join(", ")}</span>
        )}
      </span>
    </Link>
  );
}

/** Everyone linked to a lab or a unit, from their main role and from extra roles. One entry per person and role. */
export function mergeMembers(main: Person[], extra: { role: Program; start_year: number; end_year: number | null; profiles: Person | Person[] | null }[]): Member[] {
  const out: Member[] = main.map((p) => ({ ...p, role: p.program, from: p.batch_year, to: p.end_year }));
  for (const s of extra) {
    const p = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
    if (!p || out.some((m) => m.id === p.id && m.role === s.role)) continue;
    out.push({ ...p, role: s.role, from: s.start_year, to: s.end_year });
  }
  return out.sort((a, b) => (a.from ?? 9999) - (b.from ?? 9999) || a.full_name.localeCompare(b.full_name));
}

/** Group by the year they joined, oldest first. */
export function byYear(ms: Member[]): [string, Member[]][] {
  const g = new Map<string, Member[]>();
  for (const m of ms) {
    const k = m.from ? String(m.from) : "Year not given";
    g.set(k, [...(g.get(k) ?? []), m]);
  }
  return [...g.entries()];
}
