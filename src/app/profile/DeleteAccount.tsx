"use client";
import { useActionState } from "react";
import { deleteMyAccount } from "@/app/actions";
import { ConfirmButton } from "@/components/confirm/ConfirmButton";

export function DeleteAccount() {
  const [state, action] = useActionState(deleteMyAccount, {});
  return (
    <section className="card border-red-200">
      <h2 className="font-semibold text-red-800">Delete my account</h2>
      <p className="mt-1 text-sm text-stone-600">
        Permanently removes your profile, photo, contact details, applications, endorsements, posts and messages.
        This can&apos;t be undone.
      </p>
      <form action={action} className="mt-3">
        <ConfirmButton className="btn-ghost text-red-700" busyLabel="Deleting…" tone="danger" icon="🗑️" requireText="DELETE"
          title="Delete your account permanently?"
          message="Your profile, photo, contact details, applications, endorsements, posts and messages will all be deleted. This can't be undone."
          confirmLabel="Delete my account">
          Delete my account…
        </ConfirmButton>
        {state.error && <p className="mt-2 text-sm text-red-600">{state.error}</p>}
      </form>
    </section>
  );
}
