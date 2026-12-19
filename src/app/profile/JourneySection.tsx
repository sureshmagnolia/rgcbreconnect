import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile, Scientist } from "@/lib/types";
import type { Unit } from "@/lib/units";
import { journey, loadStints } from "@/lib/journey";
import { Journey } from "@/components/Journey";
import { StintForm } from "./StintForm";

/** Profile page: the "At RGCB" timeline, with extra roles the member can add or remove. */
export async function JourneySection({ supabase, profile, scientists, units }:
  { supabase: SupabaseClient; profile: Profile; scientists: Scientist[]; units: Unit[] }) {
  const [stints, { data: lab }] = await Promise.all([
    loadStints(supabase, profile.id),
    supabase.from("scientists").select("id, full_name").eq("profile_id", profile.id).maybeSingle(),
  ]);
  return (
    <section className="card mt-6 space-y-3">
      <h2 className="font-semibold">🧭 At RGCB</h2>
      <p className="text-sm text-stone-600">
        Many people had more than one role here: MSc, then PhD; a technician who did a PhD; a fellow who joined the staff.
        Add each one, so everyone who knew you in any of them can find you.
      </p>
      <Journey steps={journey(profile, stints, units, lab)} editable />
      <details>
        <summary className="cursor-pointer text-sm font-medium text-brand-700">➕ Add another role</summary>
        <StintForm scientists={scientists} units={units} />
        <p className="mt-2 text-xs text-stone-500">Became a scientist at RGCB yourself? Use the section below, so a moderator can confirm it.</p>
      </details>
    </section>
  );
}
