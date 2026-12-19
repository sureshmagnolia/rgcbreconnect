"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { addStint } from "@/app/actions";
import { homeKind, PICKABLE_ROLES, PROGRAMS } from "@/lib/constants";
import type { Program, Scientist } from "@/lib/types";
import type { Unit } from "@/lib/units";
import { PiPicker } from "@/components/PiPicker";
import { UnitPicker } from "@/components/UnitPicker";

/** Add another role at RGCB (MSc → PhD, technician → PhD, …). Scientist roles use the guide section instead. */
export function StintForm({ scientists, units }: { scientists: Scientist[]; units: Unit[] }) {
  const [state, action, busy] = useActionState(addStint, {});
  const [role, setRole] = useState<Program | "">("");
  const [start, setStart] = useState<number | null>(null);
  const [key, setKey] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) { form.current?.reset(); setRole(""); setKey((k) => k + 1); } }, [state]);
  const home = homeKind(role);

  return (
    <form ref={form} key={key} action={action} className="mt-3 grid gap-3 rounded-lg bg-stone-50 p-4 sm:grid-cols-3">
      <div className="sm:col-span-3">
        <label className="label" htmlFor="stint-role">Role</label>
        <select id="stint-role" name="role" required className="input" value={role} onChange={(e) => setRole(e.target.value as Program)}>
          <option value="" disabled>Select…</option>
          {PICKABLE_ROLES.filter((g) => g.key !== "scientists").map((g) => (
            <optgroup key={g.key} label={g.label}>
              {g.roles.map((r) => <option key={r} value={r}>{PROGRAMS[r]}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
      <div><label className="label" htmlFor="stint-start">From (year)</label>
        <input id="stint-start" name="start_year" type="number" min={1990} max={2100} required className="input"
          onChange={(e) => setStart(Number(e.target.value) || null)} /></div>
      <div><label className="label" htmlFor="stint-end">To (blank if ongoing)</label>
        <input id="stint-end" name="end_year" type="number" min={1990} max={2100} className="input" /></div>
      <div className="sm:col-span-3">
        {role && (home === "unit" || home === "lab_or_unit") && (
          <UnitPicker units={units} year={start} prefix="" label={home === "unit" ? "Where?" : "Department or facility (if not a lab)"} />
        )}
        {role && home !== "unit" && (
          <div className={home === "lab_or_unit" ? "mt-3" : ""}>
            <PiPicker scientists={scientists} label={home === "class" ? "Project lab (optional)" : "Lab (PI)"} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 sm:col-span-3">
        <button className="btn" disabled={busy}>{busy ? "Adding…" : "Add this role"}</button>
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
        {state.ok && <span className="text-sm text-brand-700">✓ {state.ok}</span>}
      </div>
    </form>
  );
}
