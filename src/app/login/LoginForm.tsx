"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [msg, setMsg] = useState("");
  const supabase = createClient();
  const redirectTo = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
    if (error) { setState("error"); setMsg(error.message); } else setState("sent");
  }

  return (
    <div className="mt-6 space-y-5">
      <button
        className="btn-ghost w-full"
        onClick={() => supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } })}
      >
        Continue with Google
      </button>
      <div className="flex items-center gap-3 text-xs text-stone-400">
        <span className="h-px flex-1 bg-stone-200" />or<span className="h-px flex-1 bg-stone-200" />
      </div>
      {state === "sent" ? (
        <p className="rounded-md bg-brand-50 p-3 text-sm text-brand-900">
          Check <b>{email}</b> for a sign-in link.
        </p>
      ) : (
        <form onSubmit={magicLink} className="space-y-3">
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" required className="input" value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="you@institute.edu" />
          <button className="btn w-full" disabled={state === "sending"}>
            {state === "sending" ? "Sending…" : "Email me a sign-in link"}
          </button>
          {state === "error" && <p className="text-sm text-red-600">{msg}</p>}
        </form>
      )}
    </div>
  );
}
