import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Scientist } from "./types";

/** All RGCB scientists for the PI picker: current first, then former, alphabetical within each. */
export async function loadScientists(supabase: SupabaseClient): Promise<Scientist[]> {
  const { data } = await supabase
    .from("scientists")
    .select("id, full_name, designation, division, is_current, profile_id")
    .order("is_current", { ascending: false })
    .order("full_name")
    .limit(2000);
  return (data ?? []).map(({ profile_id, ...s }) => ({ ...s, on_reconnect: !!profile_id }));
}
