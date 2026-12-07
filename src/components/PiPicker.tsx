"use client";
import { useId, useMemo, useRef, useState } from "react";
import type { Scientist } from "@/lib/types";

/** "Dr. K. Santhosh Kumar" → "k santhosh kumar": titles and dots don't affect search. */
const norm = (s: string) =>
  s.toLowerCase().replace(/^\s*((professor|prof|dr)\.?\s+)+/, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Searchable dropdown of RGCB scientists. Submits `scientist_id` (when picked from the list)
 * and `pi_name` (the picked name, or whatever was typed if the person isn't listed).
 * mode "self": a faculty applicant picking their own entry (no free-text fallback needed).
 */
export function PiPicker({ scientists, label, defaultId, defaultName, mode = "pi", required, prefix = "" }: {
  scientists: Scientist[]; label: string; defaultId?: string | null; defaultName?: string | null;
  mode?: "pi" | "self"; required?: boolean;
  /** Prefix for the submitted field names, so one form can hold two pickers (e.g. "guide_"). */
  prefix?: string;
}) {
  const start = scientists.find((s) => s.id === defaultId)
    ?? (defaultName ? scientists.find((s) => norm(s.full_name) === norm(defaultName)) : undefined);
  const [picked, setPicked] = useState<Scientist | null>(start ?? null);
  const [text, setText] = useState(start?.full_name ?? defaultName ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId(), inputId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => {
    const words = norm(picked ? "" : text).split(" ").filter(Boolean);
    return scientists.filter((s) => {
      const hay = norm(`${s.full_name} ${s.division ?? ""}`);
      return words.every((w) => hay.includes(w));
    });
  }, [scientists, text, picked]);
  const typedFallback = mode === "pi" && !picked && text.trim().length >= 3;
  const options = matches.length + (typedFallback ? 1 : 0);

  function choose(s: Scientist | null) {
    setPicked(s);
    if (s) setText(s.full_name);
    setOpen(false);
  }
  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      const n = Math.max(options, 1);
      const next = (active + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      setActive(next);
      listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && open && options > 0) {
      e.preventDefault();
      choose(active < matches.length ? matches[active] : null);
    } else if (e.key === "Escape") setOpen(false);
  }

  const current = matches.filter((s) => s.is_current).length;

  return (
    <div className="relative">
      <label className="label" htmlFor={inputId}>{label}</label>
      <input type="hidden" name={`${prefix}scientist_id`} value={picked?.id ?? ""} />
      <input type="hidden" name={`${prefix}pi_name`} value={picked ? picked.full_name : mode === "pi" ? text.trim() : ""} />
      <div className="relative">
        <input id={inputId} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          autoComplete="off" className="input pr-16" value={text} required={required && mode === "self"}
          placeholder={mode === "self" ? "Start typing your name…" : "Search by name or division, e.g. “Asha” or “Cancer”"}
          onChange={(e) => { setText(e.target.value); setPicked(null); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey} />
        {text && (
          <button type="button" aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-stone-400 hover:text-stone-700"
            onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(""); setPicked(null); setOpen(true); }}>✕</button>
        )}
      </div>
      {picked && (
        <p className="mt-1 text-xs text-stone-500">
          {picked.is_current ? "Current scientist" : "Former scientist"}
          {picked.designation ? ` · ${picked.designation}` : ""}{picked.division ? ` · ${picked.division}` : ""}
          {picked.on_reconnect && mode === "pi" && <span className="text-brand-700"> · on ReConnect, so they can approve you directly</span>}
        </p>
      )}
      {open && (
        <ul id={listId} ref={listRef} role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg">
          {matches.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-brand-50" : ""} ${i === current && i > 0 ? "border-t border-stone-100" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => choose(s)}>
              <span className="font-medium">{s.full_name}</span>
              {s.on_reconnect && <span className="ml-1 text-brand-700" title="On ReConnect">✓</span>}
              <span className={`chip ml-2 ${s.is_current ? "bg-brand-50 text-brand-700" : "bg-stone-100 text-stone-600"}`}>
                {s.is_current ? "Current" : "Former"}
              </span>
              {s.division && <span className="block text-xs text-stone-500">{s.division}</span>}
            </li>
          ))}
          {typedFallback && (
            <li role="option" aria-selected={active === matches.length}
              className={`cursor-pointer border-t border-stone-100 px-3 py-2 text-stone-600 ${active === matches.length ? "bg-brand-50" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(matches.length)} onClick={() => choose(null)}>
              Not in the list? Use “<b>{text.trim()}</b>”
            </li>
          )}
          {options === 0 && (
            <li className="px-3 py-2 text-stone-500">
              {mode === "self" ? "No match. Ask a moderator to add you, or check the spelling." : "Type at least 3 letters to enter a name that isn't listed."}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
