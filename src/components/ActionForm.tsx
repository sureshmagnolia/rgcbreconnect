"use client";
import { useActionState, useEffect, useRef } from "react";
import type { CState } from "@/app/community-actions";
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import type { ConfirmOptions } from "@/components/confirm/ConfirmProvider";

/**
 * A form for a server action that returns { ok } or { error }, showing the message and clearing on success.
 * Pass `confirm` to ask before submitting (uses the app-wide confirmation dialog).
 */
export function ActionForm({ action, submit, busyLabel = "Saving…", className = "space-y-3", children, confirm, danger }: {
  action: (s: CState, f: FormData) => Promise<CState>; submit: string; busyLabel?: string; className?: string;
  children: React.ReactNode; confirm?: ConfirmOptions; danger?: boolean;
}) {
  const [state, run, busy] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  const cls = danger ? "btn bg-red-600 hover:bg-red-700" : "btn";
  return (
    <form ref={ref} action={run} className={className}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        {confirm
          ? <ConfirmButton {...confirm} className={cls} busyLabel={busyLabel}>{submit}</ConfirmButton>
          : <button className={cls} disabled={busy}>{busy ? busyLabel : submit}</button>}
        {state.ok && <span className="text-sm text-brand-700">{state.ok}</span>}
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
