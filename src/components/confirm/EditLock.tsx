"use client";
import { useEffect, useState } from "react";
import { useConfirm } from "./ConfirmProvider";

/**
 * Forms open locked (read-only) so nothing changes by accident. "Edit" unlocks; a successful save locks again;
 * "Cancel" puts every field back (asking first if anything was changed).
 *
 *   const [state, action, busy] = useActionState(save, {});
 *   const lock = useEditLock(state);
 *   <form action={action} onInput={lock.touch} onChange={lock.touch}>
 *     <EditLockBar lock={lock} busy={busy} label="profile" />
 *     <fieldset key={lock.version} disabled={lock.locked}>…fields…</fieldset>
 *     <EditLockBar lock={lock} busy={busy} label="profile" compact />
 *   </form>
 */
export function useEditLock(state: { ok?: string; error?: string }) {
  const confirm = useConfirm();
  const [locked, setLocked] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(0);   // bump to remount the fields with their saved values
  const [nudged, setNudged] = useState(0);     // someone tried to type while locked: point at the Edit button

  useEffect(() => { if (state.ok) { setLocked(true); setDirty(false); } }, [state]);

  return {
    locked, dirty, version, nudged,
    edit: () => setLocked(false),
    /** Props for the fieldset: read-only look while locked, and a nudge towards Edit if someone clicks in. */
    fieldset: () => ({
      key: version, disabled: locked, className: locked ? "locked" : "",
      onPointerDown: () => { if (locked) setNudged((n) => n + 1); },
    }),
    touch: () => { if (!locked) setDirty(true); },
    cancel: async () => {
      if (dirty && !(await confirm({
        title: "Discard your changes?", message: "Everything you changed since you pressed Edit will be put back.",
        tone: "warning", confirmLabel: "Discard changes", cancelLabel: "Keep editing", icon: "↩️",
      }))) return;
      setVersion((v) => v + 1); setDirty(false); setLocked(true);
    },
  };
}

export type EditLock = ReturnType<typeof useEditLock>;

export function EditLockBar({ lock, busy, label = "details", state, compact }: {
  lock: EditLock; busy?: boolean; label?: string; state?: { ok?: string; error?: string }; compact?: boolean;
}) {
  if (lock.locked) {
    return compact ? null : (
      <div key="locked" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
        <span className="text-stone-600">
          {state?.ok && <b className="mr-1 text-brand-700">✓ {state.ok}</b>}
          🔒 Your {label} is locked to prevent accidental changes. {lock.nudged ? <b className="text-amber-800">Press Edit to make changes.</b> : null}
        </span>
        {/* key: a distinct element from Save, so the click that unlocks can never turn into a submit */}
        <button key={`edit-${lock.nudged}`} type="button" onClick={lock.edit}
          className={`btn py-1.5 ${lock.nudged ? "animate-[nudge_0.5s_ease-in-out_2] ring-4 ring-amber-300" : ""}`}>✏️ Edit</button>
      </div>
    );
  }
  return (
    <div key="editing" className={`flex flex-wrap items-center gap-3 rounded-lg px-4 py-3 text-sm ${compact ? "" : "sticky top-2 z-20 border border-amber-300 bg-amber-50 shadow-sm"}`}>
      {!compact && <span className="flex-1 text-amber-900">✏️ Editing your {label}{lock.dirty ? " (unsaved changes)" : ""}</span>}
      <button key="save" type="submit" className="btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
      <button type="button" onClick={lock.cancel} className="btn-ghost" disabled={busy}>Cancel</button>
      {state?.error && <span className="w-full text-red-600">{state.error}</span>}
    </div>
  );
}
