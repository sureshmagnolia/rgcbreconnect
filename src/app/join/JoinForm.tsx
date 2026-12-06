"use client";
import { useActionState, useState } from "react";
import { submitJoinRequest } from "@/app/actions";
import { DIVISIONS, PROGRAMS } from "@/lib/constants";
import type { FacultyEntry, JoinRequest } from "@/lib/types";
import { AvatarInput } from "@/components/AvatarInput";

export function JoinForm({ email, defaultName, previous, faculty }:
  { email: string; defaultName: string; previous: JoinRequest | null; faculty: FacultyEntry[] }) {
  const [state, action, busy] = useActionState(submitJoinRequest, {});
  const [name, setName] = useState(previous?.full_name ?? defaultName);
  const [program, setProgram] = useState<string>(previous?.program ?? "");
  const [supervisor, setSupervisor] = useState(previous?.supervisor_id ?? "");
  const isFaculty = program === "faculty";

  return (
    <form action={action} className="card space-y-5">
      <div className="rounded-md bg-stone-50 p-3 text-sm">
        Applying as <b>{email}</b>
        <span className="block text-xs text-stone-500">
          This Google address is how you&apos;ll sign in. Moderators can see it; other members cannot.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="full_name">Full name (as people at RGCB knew you)</label>
          <input id="full_name" name="full_name" required maxLength={120} className="input"
            value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="program">Your role at RGCB</label>
          <select id="program" name="program" required className="input" value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="" disabled>Select…</option>
            {Object.entries(PROGRAMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="division">Research division</label>
          <input id="division" name="division" list="divisions" className="input" defaultValue={previous?.division ?? ""} />
          <datalist id="divisions">{DIVISIONS.map((d) => <option key={d} value={d} />)}</datalist>
        </div>
        <div>
          <label className="label" htmlFor="batch_year">Year you joined</label>
          <input id="batch_year" name="batch_year" type="number" min={1990} max={2100} required className="input"
            defaultValue={previous?.batch_year ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="end_year">Year you left <span className="font-normal text-stone-400">(blank if still there)</span></label>
          <input id="end_year" name="end_year" type="number" min={1990} max={2100} className="input"
            defaultValue={previous?.end_year ?? ""} />
        </div>
        {isFaculty ? (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
            Faculty accounts can approve their own students, so moderators verify every faculty application
            personally. Member endorsements help, but they don&apos;t approve a faculty application on their own.
          </p>
        ) : (
          <>
            {faculty.length > 0 && (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="supervisor_id">Your PI / supervisor</label>
                <select id="supervisor_id" name="supervisor_id" className="input" value={supervisor}
                  onChange={(e) => setSupervisor(e.target.value)}>
                  <option value="">Not listed / not applicable</option>
                  {faculty.map((x) => (
                    <option key={x.id} value={x.id}>{x.full_name}{x.division ? ` (${x.division})` : ""}</option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-stone-500">
                  These faculty are already members. If you pick yours, they can approve you directly.
                </p>
              </div>
            )}
            {!supervisor && (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="pi_name">PI / Lab{faculty.length > 0 ? " (if not listed above)" : ""}</label>
                <input id="pi_name" name="pi_name" className="input" placeholder="Dr. …" defaultValue={previous?.pi_name ?? ""} />
              </div>
            )}
          </>
        )}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="vouchers">Who at RGCB can vouch for you?</label>
          <input id="vouchers" name="vouchers" maxLength={500} className="input" defaultValue={previous?.vouchers ?? ""}
            placeholder="Labmates, batchmates or your PI, e.g. Anjali R. (PhD 2014), Rahul M. (MSc 2016)" />
          <p className="mt-1 text-xs text-stone-500">Members who recognise these names are more likely to endorse you quickly.</p>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="evidence">Anything else that helps people recognise you</label>
          <textarea id="evidence" name="evidence" rows={3} maxLength={1000} className="input" defaultValue={previous?.evidence ?? ""}
            placeholder="Thesis or project title, a paper with an RGCB affiliation, your hostel or batch nickname…" />
        </div>
        <div className="sm:col-span-2">
          <span className="label">Profile photo <span className="font-normal text-stone-400">(recommended: helps people recognise you)</span></span>
          <AvatarInput name="photo" personName={name} initial={previous?.photo} />
        </div>
      </div>

      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn" disabled={busy}>{busy ? "Submitting…" : "Submit application"}</button>
    </form>
  );
}
