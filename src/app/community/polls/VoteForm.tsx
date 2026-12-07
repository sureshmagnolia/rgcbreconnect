"use client";
import { useActionState, useState } from "react";
import { castPollVote } from "@/app/community-actions";

export const CHOICE_LABEL: Record<string, string> = {
  agree: "👍 Agree", disagree: "👎 Don't agree", neutral: "😐 Neutral", other: "💬 Something else to say",
};

export function VoteForm({ pollId, mine }: {
  pollId: string; mine: { choice: string | null; comment: string | null; open: boolean | null };
}) {
  const [state, run, busy] = useActionState(castPollVote, {});
  const [choice, setChoice] = useState(mine.choice ?? "");
  const [vis, setVis] = useState(mine.choice ? (mine.open ? "open" : "secret") : "");
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="poll_id" value={pollId} />
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">Your vote</legend>
        {Object.entries(CHOICE_LABEL).map(([v, label]) => (
          <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${choice === v ? "border-brand-500 bg-brand-50 font-medium" : "border-stone-300"}`}>
            <input type="radio" name="choice" value={v} checked={choice === v} onChange={() => setChoice(v)} required />
            {label}
          </label>
        ))}
      </fieldset>
      {choice && (
        <textarea name="comment" rows={2} maxLength={500} required={choice === "other"} defaultValue={mine.comment ?? ""}
          className="input" placeholder={choice === "other" ? "What would you like to say?" : "Add a comment (optional)"} />
      )}
      <fieldset className="space-y-1 rounded-md bg-stone-50 p-3 text-sm">
        <legend className="mb-1 font-medium">How should your vote be shown?</legend>
        <label className="flex cursor-pointer items-start gap-2">
          <input type="radio" name="visibility" value="open" checked={vis === "open"} onChange={() => setVis("open")} required className="mt-1" />
          <span><b>Open vote</b>: members see your name, your choice and your comment.</span>
        </label>
        <label className="flex cursor-pointer items-start gap-2">
          <input type="radio" name="visibility" value="secret" checked={vis === "secret"} onChange={() => setVis("secret")} className="mt-1" />
          <span><b>Secret vote</b>: only you see your choice. Everyone else, moderators included, sees only the counts.</span>
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={busy}>{busy ? "Saving…" : mine.choice ? "Update my vote" : "Vote"}</button>
        {state.ok && <span className="text-sm text-brand-700">{state.ok}</span>}
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
