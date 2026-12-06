"use client";
import { useActionState, useState } from "react";
import { reportContent } from "@/app/community-actions";

/** "Report" link that opens a one-line reason box; reports go to the admins' queue. */
export function ReportButton({ target, id }: { target: "post" | "comment"; id: string }) {
  const [open, setOpen] = useState(false);
  const [state, run, busy] = useActionState(reportContent, {});
  if (state.ok) return <span className="ml-2 text-xs text-brand-700">Reported. Thanks!</span>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="ml-2 text-xs text-stone-400 hover:text-amber-700">Report</button>;
  return (
    <form action={run} className="mt-1 flex w-full flex-wrap items-center gap-1">
      <input type="hidden" name="target" value={target} /><input type="hidden" name="id" value={id} />
      <input name="reason" required minLength={3} maxLength={500} autoFocus className="input flex-1 py-1 text-xs" placeholder="What's wrong? (spam, offensive, private info…)" />
      <button className="btn-ghost py-1 text-xs" disabled={busy}>Send</button>
      <button type="button" className="text-xs text-stone-400" onClick={() => setOpen(false)}>Cancel</button>
      {state.error && <span className="w-full text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
