"use client";
import { useId, useMemo, useRef, useState } from "react";
import { otherNames, UNIT_KIND, unitNameAt, type Unit } from "@/lib/units";

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Searchable list of departments, facilities and sections, matched on every name they have had.
 * Submits `unit_id` (picked) and `unit_text` (typed, when the name isn't listed: a moderator links it later).
 * `year` shows each unit under the name it had then.
 */
export function UnitPicker({ units, label, year, defaultId, defaultText, prefix = "", required, hint }: {
  units: Unit[]; label: string; year?: number | null; defaultId?: string | null; defaultText?: string | null;
  prefix?: string; required?: boolean; hint?: string;
}) {
  const start = units.find((u) => u.id === defaultId) ?? null;
  const [picked, setPicked] = useState<Unit | null>(start);
  const [text, setText] = useState(start ? unitNameAt(start, year) : defaultText ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId(), inputId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => {
    const words = norm(picked ? "" : text).split(" ").filter(Boolean);
    return units.filter((u) => {
      const hay = norm([u.name, ...otherNames(u), UNIT_KIND[u.kind]].join(" "));
      return words.every((w) => hay.includes(w));
    });
  }, [units, text, picked]);
  const typedFallback = !picked && text.trim().length >= 2
    && !matches.some((u) => [u.name, ...otherNames(u)].some((n) => norm(n) === norm(text)));
  const options = matches.length + (typedFallback ? 1 : 0);

  function choose(u: Unit | null) {
    setPicked(u);
    if (u) setText(unitNameAt(u, year));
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

  const then = picked ? unitNameAt(picked, year) : null;

  return (
    <div className="relative">
      <label className="label" htmlFor={inputId}>{label}</label>
      <input type="hidden" name={`${prefix}unit_id`} value={picked?.id ?? ""} />
      <input type="hidden" name={`${prefix}unit_text`} value={picked ? "" : text.trim()} />
      <div className="relative">
        <input id={inputId} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          autoComplete="off" className="input pr-10" value={text} required={required}
          placeholder="Type the name as you knew it, e.g. “Technical Department”"
          onChange={(e) => { setText(e.target.value); setPicked(null); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey} />
        {text && (
          <button type="button" aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-stone-400 hover:text-stone-700"
            onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(""); setPicked(null); setOpen(true); }}>✕</button>
        )}
      </div>
      <p className="mt-1 text-xs text-stone-500">
        {picked ? <>{UNIT_KIND[picked.kind]}{then !== picked.name ? <> · now called <b>{picked.name}</b></> : null}</>
          : text.trim() && matches.length === 0 ? "Not in the list yet: that's fine. A moderator will add it, under the name you knew."
          : hint ?? "Names change over time: search for the name from your years, or today's name."}
      </p>
      {open && (
        <ul id={listId} ref={listRef} role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg">
          {matches.map((u, i) => {
            const shown = unitNameAt(u, year), former = otherNames(u).filter((n) => n !== shown);
            return (
              <li key={u.id} role="option" aria-selected={i === active}
                className={`cursor-pointer px-3 py-2 ${i === active ? "bg-brand-50" : ""}`}
                onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => choose(u)}>
                <span className="font-medium">{shown}</span>
                <span className="chip ml-2 bg-stone-100 text-stone-600">{UNIT_KIND[u.kind]}</span>
                {(shown !== u.name || former.length > 0) && (
                  <span className="block text-xs text-stone-500">
                    {shown !== u.name ? `Now ${u.name}` : `Also known as ${former.join(", ")}`}
                  </span>
                )}
              </li>
            );
          })}
          {typedFallback && (
            <li role="option" aria-selected={active === matches.length}
              className={`cursor-pointer border-t border-stone-100 px-3 py-2 text-stone-600 ${active === matches.length ? "bg-brand-50" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(matches.length)} onClick={() => choose(null)}>
              Not listed? Use “<b>{text.trim()}</b>”
            </li>
          )}
          {options === 0 && <li className="px-3 py-2 text-stone-500">Type the name as you knew it.</li>}
        </ul>
      )}
    </div>
  );
}
