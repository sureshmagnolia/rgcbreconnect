"use client";
import { useActionState, useState } from "react";
import { deleteMyAccount } from "@/app/actions";

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [state, action, busy] = useActionState(deleteMyAccount, {});
  return (
    <section className="card border-red-200">
      <h2 className="font-semibold text-red-800">Delete my account</h2>
      <p className="mt-1 text-sm text-stone-600">
        Permanently removes your profile, photo, contact details, applications, endorsements, posts and messages.
        This can&apos;t be undone.
      </p>
      {open ? (
        <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
          <input name="confirm" className="input max-w-40" placeholder="Type DELETE" autoComplete="off" />
          <button className="btn bg-red-600 hover:bg-red-700" disabled={busy}>{busy ? "Deleting…" : "Delete permanently"}</button>
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          {state.error && <p className="w-full text-sm text-red-600">{state.error}</p>}
        </form>
      ) : (
        <button className="btn-ghost mt-3 text-red-700" onClick={() => setOpen(true)}>Delete my account…</button>
      )}
    </section>
  );
}
