"use client";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";

/**
 * One confirmation dialog for the whole app (never the browser's confirm()).
 *
 *   const confirm = useConfirm();
 *   if (await confirm({ title: "Delete this post?", tone: "danger", confirmLabel: "Delete" })) …
 *
 * In server-rendered forms use <ConfirmButton> instead; it calls this for you.
 */
export type ConfirmOptions = {
  title: string;
  /** Plain text or JSX explaining what will happen. */
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for deletes/removals (red), "warning" for reversible but serious, "default" otherwise. */
  tone?: "danger" | "warning" | "default";
  /** For the most serious actions: the person must type this word (e.g. "DELETE") to enable the button. */
  requireText?: string;
  /** Emoji or short icon shown in the header. */
  icon?: string;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };
const Ctx = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

export function useConfirm() {
  const confirm = useContext(Ctx);
  if (!confirm) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return confirm;
}

const TONE = {
  danger: { icon: "⚠️", btn: "bg-red-600 hover:bg-red-700 focus-visible:outline-red-600", ring: "bg-red-50" },
  warning: { icon: "⚠️", btn: "bg-amber-600 hover:bg-amber-700 focus-visible:outline-amber-600", ring: "bg-amber-50" },
  default: { icon: "❔", btn: "bg-brand-600 hover:bg-brand-700 focus-visible:outline-brand-600", ring: "bg-brand-50" },
};

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId(), descId = useId();

  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => {
    setTyped("");
    setPending({ ...o, resolve });
  }), []);

  useEffect(() => {
    const d = dialog.current;
    if (pending && d && !d.open) d.showModal();
  }, [pending]);

  const close = (ok: boolean) => {
    pending?.resolve(ok);
    dialog.current?.close();
    setPending(null);
  };

  const tone = TONE[pending?.tone ?? "default"];
  const blocked = !!pending?.requireText && typed.trim().toUpperCase() !== pending.requireText.toUpperCase();

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={pending?.message ? descId : undefined}
        onCancel={(e) => { e.preventDefault(); close(false); }}          // Esc
        onClick={(e) => { if (e.target === dialog.current) close(false); }} // click outside
        className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-white p-0 shadow-2xl backdrop:bg-stone-900/50 backdrop:backdrop-blur-[1px] sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        {pending && (
          <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (!blocked) close(true); }} className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <div className="flex items-start gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl ${tone.ring}`} aria-hidden>
                {pending.icon ?? tone.icon}
              </span>
              <div className="min-w-0 space-y-1">
                <h2 id={titleId} className="text-lg font-semibold leading-snug">{pending.title}</h2>
                {pending.message && <div id={descId} className="text-sm text-stone-600">{pending.message}</div>}
              </div>
            </div>
            {pending.requireText && (
              <label className="block text-sm">
                Type <b className="font-mono">{pending.requireText}</b> to confirm
                <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off"
                  className="input mt-1 font-mono" aria-label={`Type ${pending.requireText} to confirm`} />
              </label>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => close(false)} className="btn-ghost" autoFocus={!pending.requireText}>
                {pending.cancelLabel ?? "Cancel"}
              </button>
              <button type="submit" disabled={blocked}
                className={`btn text-white disabled:cursor-not-allowed disabled:opacity-50 ${tone.btn}`}>
                {pending.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </Ctx.Provider>
  );
}
