"use client";
import { useOptimistic, useTransition } from "react";
import { toggleReaction } from "@/app/social-actions";
import { REACTIONS } from "@/lib/constants";

type R = { emoji: string; count: number; mine: boolean };

export function Reactions({ postId, initial }: { postId: string; initial: R[] }) {
  const [, start] = useTransition();
  const [list, apply] = useOptimistic(initial, (cur: R[], emoji: string) => {
    const hit = cur.find((r) => r.emoji === emoji);
    if (!hit) return [...cur, { emoji, count: 1, mine: true }];
    return cur.map((r) => r.emoji !== emoji ? r : { ...r, mine: !r.mine, count: r.count + (r.mine ? -1 : 1) })
      .filter((r) => r.count > 0);
  });
  const click = (emoji: string) => start(async () => { apply(emoji); await toggleReaction(postId, emoji); });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {list.map((r) => (
        <button key={r.emoji} onClick={() => click(r.emoji)}
          className={`rounded-full px-2 py-0.5 text-sm ring-1 ${r.mine ? "bg-brand-50 ring-brand-500" : "bg-white ring-stone-200 hover:bg-stone-50"}`}>
          {r.emoji} <span className="text-xs text-stone-600">{r.count}</span>
        </button>
      ))}
      <div className="group relative">
        <button className="rounded-full px-2 py-0.5 text-sm text-stone-400 ring-1 ring-stone-200 hover:text-stone-700" aria-label="Add reaction">☺︎+</button>
        <div className="invisible absolute bottom-full left-0 z-10 mb-1 flex gap-1 rounded-full bg-white p-1 shadow-lg ring-1 ring-stone-200 group-focus-within:visible group-hover:visible">
          {REACTIONS.map((e) => (
            <button key={e} onClick={() => click(e)} className="rounded-full px-1.5 text-lg hover:scale-125 transition">{e}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
