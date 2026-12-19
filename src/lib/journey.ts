import type { SupabaseClient } from "@supabase/supabase-js";
import { roleLabel } from "./constants";
import type { Profile, Program } from "./types";
import { unitLabel, type Unit } from "./units";

export type Stint = { id: string; role: Program; start_year: number; end_year: number | null;
  scientist_id: string | null; pi_name: string | null; unit_id: string | null; unit_text: string | null };

/** One line of someone's "At RGCB" journey. */
export type Step = { key: string; role: string; home: string | null; now: string | null; from: number | null; to: number | null;
  stintId?: string; unitId?: string | null; labId?: string | null };

export async function loadStints(supabase: SupabaseClient, profileId: string): Promise<Stint[]> {
  const { data } = await supabase.from("profile_stints")
    .select("id, role, start_year, end_year, scientist_id, pi_name, unit_id, unit_text")
    .eq("profile_id", profileId).order("start_year");
  return (data ?? []) as Stint[];
}

function where(role: Program, year: number | null, s: { pi_name: string | null; unit_id?: string | null; unit_text?: string | null },
               units: Unit[]): { home: string | null; now: string | null } {
  const u = s.unit_id ? units.find((x) => x.id === s.unit_id) : undefined;
  if (u) { const l = unitLabel(u, year); return { home: l.then, now: l.now }; }
  if (s.unit_text) return { home: s.unit_text, now: null };
  if (s.pi_name) return { home: role === "msc" || role === "trainee" ? `Project in the ${s.pi_name} lab` : `${s.pi_name} lab`, now: null };
  if ((role === "msc" || role === "trainee") && year) return { home: `Class of ${year}`, now: null };
  return { home: null, now: null };
}

/**
 * The main role (from the profile), any extra roles, and their own lab if they head one, oldest first.
 * `headsLab`: the scientist entry linked to this profile, if any.
 */
export function journey(p: Profile, stints: Stint[], units: Unit[], headsLab?: { id: string; full_name: string } | null): Step[] {
  const steps: Step[] = [{
    key: "main", role: roleLabel(p.program, p.end_year), from: p.batch_year, to: p.end_year,
    ...(p.program === "faculty" ? { home: headsLab ? "Heads their own lab" : null, now: null } : where(p.program, p.batch_year, p, units)),
    unitId: p.unit_id, labId: p.program === "faculty" ? headsLab?.id : p.scientist_id,
  }];
  for (const s of stints) {
    steps.push({ key: s.id, stintId: s.id, role: roleLabel(s.role, s.end_year), from: s.start_year, to: s.end_year,
      ...where(s.role, s.start_year, s, units), unitId: s.unit_id, labId: s.scientist_id });
  }
  if (headsLab && p.program !== "faculty") {
    steps.push({ key: "guide", role: "Scientist", home: "Heads their own lab", now: null, from: null, to: null, labId: headsLab.id });
  }
  return steps.sort((a, b) => (a.from ?? 9999) - (b.from ?? 9999));
}

export const years = (s: Step) => (s.from ? `${s.from}–${s.to ?? "present"}` : "");
