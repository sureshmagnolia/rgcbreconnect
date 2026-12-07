"use client";
import { useRef, useState, useTransition } from "react";
import { flushSync, useFormStatus } from "react-dom";
import { useConfirm, type ConfirmOptions } from "./ConfirmProvider";

/**
 * A submit button that asks first. Drop it into any form (server-rendered ones too) in place of <button>:
 *
 *   <form action={deletePost}>
 *     <input type="hidden" name="id" value={post.id} />
 *     <ConfirmButton title="Delete this post?" message="It can't be undone." tone="danger" confirmLabel="Delete">
 *       Delete
 *     </ConfirmButton>
 *   </form>
 *
 * - The form's own validation (required fields etc.) runs before the dialog opens.
 * - `action`: run a different server action with this form's data (like formAction on a button).
 * - `requireText`: the person types this word; it is also sent as the form field "confirm".
 */
export function ConfirmButton({
  children, className = "btn-ghost", busyLabel, action, disabled, tooltip, ...opts
}: ConfirmOptions & {
  children: React.ReactNode; className?: string; busyLabel?: string; disabled?: boolean;
  action?: (f: FormData) => unknown;
  /** Tooltip on the button itself (the dialog's heading is `title`). */
  tooltip?: string;
}) {
  const confirm = useConfirm();
  const ref = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState("");
  const [running, start] = useTransition();
  const { pending } = useFormStatus();
  const busy = pending || running;

  async function onClick() {
    const form = ref.current?.form;
    if (!form || busy) return;
    if (!form.reportValidity()) return;
    if (!(await confirm(opts))) return;
    if (opts.requireText) flushSync(() => setTyped(opts.requireText!));
    if (action) {
      const data = new FormData(form);
      if (opts.requireText) data.set("confirm", opts.requireText);
      start(async () => { await action(data); });
    } else {
      form.requestSubmit();
    }
  }

  return (
    <>
      {opts.requireText && <input type="hidden" name="confirm" value={typed} />}
      <button ref={ref} type="button" onClick={onClick} disabled={disabled || busy} className={className}
        title={tooltip} aria-busy={busy || undefined}>
        {busy && busyLabel ? busyLabel : children}
      </button>
    </>
  );
}
