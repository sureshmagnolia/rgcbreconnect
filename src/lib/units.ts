import type { SupabaseClient } from "@supabase/supabase-js";

export type UnitName = { id: string; name: string; from_year: number | null; to_year: number | null };
export type Unit = { id: string; kind: "department" | "facility" | "section"; name: string; description: string | null;
  closed_year: number | null; unit_names: UnitName[] };

export const UNIT_KIND: Record<Unit["kind"], string> = { department: "Department", facility: "Facility", section: "Section" };

/** All departments, facilities and sections with their name history (a short list). */
export async function loadUnits(supabase: SupabaseClient): Promise<Unit[]> {
  const { data } = await supabase.from("units")
    .select("id, kind, name, description, closed_year, unit_names(id, name, from_year, to_year)").order("name");
  return ((data ?? []) as Unit[]).map((u) => ({
    ...u, unit_names: [...u.unit_names].sort((a, b) => (a.from_year ?? 0) - (b.from_year ?? 0)),
  }));
}

/** The name a unit had in a given year (same rule as the database's unit_name_at). */
export function unitNameAt(u: Unit, year?: number | null): string {
  if (!year) return u.name;
  const fits = u.unit_names.filter((n) => (n.from_year == null || n.from_year <= year) && (n.to_year == null || n.to_year >= year));
  fits.sort((a, b) => (a.to_year ?? 9999) - (b.to_year ?? 9999) || (b.from_year ?? 0) - (a.from_year ?? 0));
  return fits[0]?.name ?? u.name;
}

/** "Technical Department (now Instrumentation Facility)": the name from their time, with today's name. */
export function unitLabel(u: Unit, year?: number | null): { then: string; now: string | null } {
  const then = unitNameAt(u, year);
  return { then, now: then !== u.name ? u.name : null };
}

/** Earlier names, for "formerly …" lines and search. */
export const otherNames = (u: Unit) => u.unit_names.filter((n) => n.name !== u.name).map((n) => n.name);
