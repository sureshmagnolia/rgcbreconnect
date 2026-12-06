"use client";
import { useActionState, useEffect, useRef } from "react";
import { addComment } from "@/app/social-actions";

export function CommentForm({ postId }: { postId: string }) {
  const [state, action, busy] = useActionState(addComment, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state.nonce, state.ok]);
  return (
    <form ref={ref} action={action} className="flex gap-2">
      <input type="hidden" name="post_id" value={postId} />
      <input name="body" required maxLength={1000} className="input py-1.5" placeholder="Write a comment…" />
      <button className="btn-ghost py-1.5" disabled={busy}>Send</button>
      {state.error && <span className="self-center text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
