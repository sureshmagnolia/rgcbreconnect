"use client";
import { useActionState } from "react";
import { sendContact } from "@/app/actions";

export function ContactForm({ toProfile, name }: { toProfile: string; name: string }) {
  const [state, action, busy] = useActionState(sendContact, {});
  if (state.ok) return <div className="card bg-brand-50 text-sm text-brand-900">{state.ok}</div>;
  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-semibold">Message {name.split(" ")[0]}</h2>
      <p className="text-xs text-stone-500">
        Sent by email through a relay. They see your name and can reply to you; you do not see their address.
      </p>
      <input type="hidden" name="to_profile" value={toProfile} />
      <input name="subject" required maxLength={150} className="input" placeholder="Subject" />
      <textarea name="message" required minLength={10} maxLength={3000} rows={5} className="input"
        placeholder="Hi! I'm moving to Heidelberg for a postdoc and…" />
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn w-full" disabled={busy}>{busy ? "Sending…" : "Send message"}</button>
    </form>
  );
}
