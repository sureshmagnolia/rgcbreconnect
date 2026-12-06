"use client";
import { useActionState, useEffect, useRef } from "react";
import type { CState } from "@/app/community-actions";

/** A form for a server action that returns { ok } or { error }, showing the message and clearing on success. */
export function ActionForm({ action, submit, busyLabel = "Saving…", className = "space-y-3", children }: {
  action: (s: CState, f: FormData) => Promise<CState>; submit: string; busyLabel?: string; className?: string; children: React.ReactNode;
}) {
  const [state, run, busy] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={run} className={className}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={busy}>{busy ? busyLabel : submit}</button>
        {state.ok && <span className="text-sm text-brand-700">{state.ok}</span>}
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
