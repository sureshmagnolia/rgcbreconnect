"use client";
import { useActionState, useState } from "react";
import { confirmMyRole } from "@/app/actions";
import { homeKind, PICKABLE_ROLES, PROGRAMS } from "@/lib/constants";
import type { Program } from "@/lib/types";
import type { Unit } from "@/lib/units";
import { UnitPicker } from "./UnitPicker";

/** One-time prompt for members in the old mixed categories ("Project Fellow / Staff", "Technical / Admin Staff", "Other"). */
export function RoleReview({ current, year, units }: { current: Program; year: number | null; units: Unit[] }) {
  const [state, action, busy] = useActionState(confirmMyRole, {});
  const [role, setRole] = useState<Program | "">(current === "staff" ? "" : current);
  if (state.ok) return <p className="card border-brand-100 bg-brand-50 text-sm text-brand-900">✓ {state.ok}</p>;
  const home = homeKind(role);
  return (
    <form action={action} className="card space-y-3 border-amber-200 bg-amber-50/60">
      <div>
        <h2 className="font-semibold">Help us show your role properly</h2>
        <p className="text-sm text-stone-600">
          We used to group several roles together. Pick the one that describes your time at RGCB best: it takes a few seconds,
          and only changes how your profile reads.
        </p>
      </div>
      <select name="role" required className="input" value={role} onChange={(e) => setRole(e.target.value as Program)} aria-label="Your role">
        <option value="" disabled>Select…</option>
        {PICKABLE_ROLES.filter((g) => g.key !== "scientists").map((g) => (
          <optgroup key={g.key} label={g.label}>{g.roles.map((r) => <option key={r} value={r}>{PROGRAMS[r]}</option>)}</optgroup>
        ))}
        <optgroup label="Something else"><option value="other">My role isn&apos;t listed</option></optgroup>
      </select>
      {role && (home === "unit" || home === "lab_or_unit") && (
        <UnitPicker units={units} year={year} label="Department, facility or section (optional)" />
      )}
      <div className="flex items-center gap-3">
        <button className="btn" disabled={busy || !role}>{busy ? "Saving…" : "Save"}</button>
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
      <p className="text-xs text-stone-500">Were you a scientist here? Use “Became a scientist at RGCB?” on your profile, so a moderator can confirm it.</p>
    </form>
  );
}
