"use client";
import { useId, useMemo, useState } from "react";
import { COMMON_COUNTRIES, COUNTRIES, COUNTRY_ALIASES } from "@/lib/countries";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Searchable country dropdown. Submits the chosen country's name in `name`. */
export function CountryPicker({ name = "country", label = "Country", defaultValue, placeholder = "Search countries…", allowAny = false }:
  { name?: string; label?: string; defaultValue?: string | null; placeholder?: string; allowAny?: boolean }) {
  const [value, setValue] = useState(defaultValue ?? "");
  const [text, setText] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();

  const matches = useMemo(() => {
    const q = norm(text === value ? "" : text);
    if (!q) return [...COMMON_COUNTRIES, ...COUNTRIES.filter((c) => !COMMON_COUNTRIES.includes(c))];
    const alias = COUNTRY_ALIASES[q];
    const hits = COUNTRIES.filter((c) => norm(c).includes(q))
      .sort((a, b) => Number(!norm(b).startsWith(q)) - Number(!norm(a).startsWith(q)) || 0);
    return alias && !hits.includes(alias) ? [alias, ...hits] : hits;
  }, [text, value]);

  function choose(c: string) { setValue(c); setText(c); setOpen(false); }

  return (
    <div className="relative">
      {label && <label className="label" htmlFor={id}>{label}</label>}
      <input type="hidden" name={name} value={allowAny ? text.trim() : value} />
      <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" className="input"
        value={text} placeholder={placeholder}
        onChange={(e) => { setText(e.target.value); if (!e.target.value) setValue(""); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => { setOpen(false); if (!allowAny) setText(value); }, 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); choose(matches[active]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && (
        <ul id={`${id}-list`} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg">
          {value && (
            <li className="cursor-pointer px-3 py-2 text-stone-500" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { setValue(""); setText(""); setOpen(false); }}>Clear</li>
          )}
          {matches.length === 0 && <li className="px-3 py-2 text-stone-500">No country matches “{text}”.</li>}
          {matches.map((c, i) => (
            <li key={c} role="option" aria-selected={c === value}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-brand-50" : ""} ${c === value ? "font-semibold" : ""}
                ${!text && i === COMMON_COUNTRIES.length ? "border-t border-stone-100" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => choose(c)}>
              {c}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
