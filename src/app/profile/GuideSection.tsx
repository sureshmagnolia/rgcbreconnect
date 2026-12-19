import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ActionForm } from "@/components/ActionForm";
import { PiPicker } from "@/components/PiPicker";
import { claimGuide, withdrawGuideClaim } from "@/app/actions";
import type { Profile, Scientist } from "@/lib/types";

/**
 * "I'm also a guide / PI at RGCB": for members who studied here and later became scientists.
 * Their own student record (and lab family) stays; they additionally head their own lab.
 */
export async function GuideSection({ supabase, profile, scientists }: { supabase: SupabaseClient; profile: Profile; scientists: Scientist[] }) {
  const [{ data: mine }, { data: claim }] = await Promise.all([
    supabase.from("scientists").select("id, full_name").eq("profile_id", profile.id).maybeSingle(),
    supabase.from("guide_claims").select("scientist_id, new_name, status, reviewer_note").eq("profile_id", profile.id).maybeSingle(),
  ]);
  const claimName = claim ? (claim.new_name ?? scientists.find((s) => s.id === claim.scientist_id)?.full_name ?? "") : "";

  // Most members are not guides: keep this folded away unless it applies to them.
  const relevant = !!mine || !!claim;
  return (
    <details id="guide" open={relevant} className="card mt-6 scroll-mt-4 space-y-3 [&[open]>summary]:mb-3">
      <summary className="cursor-pointer font-semibold">🧑‍🔬 {mine ? "Your lab" : "Became a scientist at RGCB?"}</summary>
      {mine ? (
        <p className="text-sm">
          ✓ You head the <Link href={`/labs/${mine.id}`} className="font-medium text-brand-700 hover:underline">{mine.full_name} lab</Link>.
          Applicants who name you as their supervisor can be approved by you on the Applications page.
          {profile.pi_name && profile.program !== "faculty" && <> You are still part of the <b>{profile.pi_name}</b> lab family as a former student.</>}
        </p>
      ) : claim?.status === "pending" ? (
        <div className="space-y-2 text-sm">
          <p>⏳ Waiting for a moderator to confirm you as the guide of <b>{claimName}</b>.</p>
          <form action={withdrawGuideClaim}><ConfirmButton className="text-xs text-stone-500 underline" tone="warning"
            title="Withdraw your guide request?" message="The moderators will no longer see it. You can ask again later." confirmLabel="Withdraw">Withdraw request</ConfirmButton></form>
        </div>
      ) : (
        <>
          <p className="text-sm text-stone-600">
            Did you study at RGCB and later become a scientist guiding students here? Ask to be linked to your own lab.
            You stay in your own PI&apos;s lab family as a student, and you also head your own lab, where you can
            approve your students. A moderator confirms it first.
          </p>
          {claim?.status === "declined" && (
            <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">
              Your last request was not confirmed{claim.reviewer_note ? `: ${claim.reviewer_note}` : "."} You can ask again.
            </p>
          )}
          <ActionForm action={claimGuide} submit="Ask to be linked as a guide" busyLabel="Sending…">
            <PiPicker scientists={scientists} prefix="guide_" label="Your own name in the RGCB scientist list (or type it if you're not listed)" />
            <div><label className="label" htmlFor="guide_note">Your designation and years as a scientist (helps moderators)</label>
              <input id="guide_note" name="guide_note" maxLength={500} className="input" placeholder="Scientist E-I, 2016–present" /></div>
          </ActionForm>
        </>
      )}
    </details>
  );
}
