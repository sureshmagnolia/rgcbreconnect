"use client";
import { useActionState, useState } from "react";
import { submitJoinRequest } from "@/app/actions";
import { homeKind, PICKABLE_ROLES, PROGRAMS } from "@/lib/constants";
import type { JoinRequest, Program, Scientist } from "@/lib/types";
import type { Unit } from "@/lib/units";
import { UnitPicker } from "@/components/UnitPicker";
import { PiPicker } from "@/components/PiPicker";
import { AvatarInput } from "@/components/AvatarInput";

export function JoinForm({ email, defaultName, previous, scientists, units, adminSetup }:
  { email: string; defaultName: string; previous: JoinRequest | null; scientists: Scientist[]; units: Unit[]; adminSetup?: boolean }) {
  const [state, action, busy] = useActionState(submitJoinRequest, {});
  const [name, setName] = useState(previous?.full_name ?? defaultName);
  const [program, setProgram] = useState<string>(previous?.program ?? "");
  const isFaculty = program === "faculty";
  const home = homeKind(program as Program | "");
  const [joined, setJoined] = useState<number | null>(previous?.batch_year ?? null);
  // Technical staff (and "not listed") worked either in a lab or in a department/facility.
  const [where, setWhere] = useState<"lab" | "unit">(previous?.unit_id || previous?.unit_text ? "unit" : "lab");
  const [alsoGuide, setAlsoGuide] = useState(false);
  const [sameWa, setSameWa] = useState(!previous?.whatsapp || previous.whatsapp === previous.phone);

  return (
    <form action={action} className="card space-y-5">
      <div className="rounded-md bg-stone-50 p-3 text-sm">
        Applying as <b>{email}</b>
        <span className="block text-xs text-stone-500">
          This Google address is how you&apos;ll sign in. Moderators can see it and may use it for alumni-network
          announcements; other members cannot see it unless you choose to show it.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="full_name">Full name (as people at RGCB knew you)</label>
          <input id="full_name" name="full_name" required maxLength={120} className="input"
            value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="program">What did you do at RGCB?</label>
          <select id="program" name="program" required className="input" value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="" disabled>Select…</option>
            {PICKABLE_ROLES.map((g) => (
              <optgroup key={g.key} label={g.label}>
                {g.roles.map((r) => <option key={r} value={r}>{r === "faculty" ? "Scientist (current or former)" : PROGRAMS[r]}</option>)}
              </optgroup>
            ))}
            <optgroup label="Something else">
              <option value="other">My role isn&apos;t listed (tell us in Comments)</option>
            </optgroup>
          </select>
          {program && <p className="mt-1 text-xs text-stone-500">Had more than one role over the years? Choose your main one: you can add the others to your profile after you join.</p>}
        </div>
        {(home !== "unit" || !program) && (
          <div>
            <label className="label" htmlFor="division">Research division <span className="font-normal text-stone-400">(optional)</span></label>
            <input id="division" name="division" maxLength={120} className="input" defaultValue={previous?.division ?? ""}
              placeholder="e.g. Cancer Research, Neurobiology" />
          </div>
        )}
        <div>
          <label className="label" htmlFor="batch_year">{home === "class" ? "Year you joined (your class)" : "Year you joined"}</label>
          <input id="batch_year" name="batch_year" type="number" min={1990} max={2100} required className="input"
            defaultValue={previous?.batch_year ?? ""} onChange={(e) => setJoined(Number(e.target.value) || null)} />
        </div>
        <div>
          <label className="label" htmlFor="end_year">Year you left <span className="font-normal text-stone-400">(blank if still there)</span></label>
          <input id="end_year" name="end_year" type="number" min={1990} max={2100} className="input"
            defaultValue={previous?.end_year ?? ""} />
        </div>
        {isFaculty ? (
          <div className="space-y-2 sm:col-span-2">
            <PiPicker key="self" mode="self" scientists={scientists} label="Which RGCB scientist are you?"
              defaultId={previous?.scientist_id} />
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              Scientist accounts can approve their own students, so moderators verify every scientist application
              personally. Member endorsements help, but they don&apos;t approve a scientist application on their own.
            </p>
          </div>
        ) : (
          <div className="sm:col-span-2">
            {home === "lab_or_unit" && (
              <fieldset className="mb-3">
                <legend className="label">Where did you work?</legend>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2"><input type="radio" checked={where === "lab"} onChange={() => setWhere("lab")} /> In a lab</label>
                  <label className="flex items-center gap-2"><input type="radio" checked={where === "unit"} onChange={() => setWhere("unit")} /> In a department, facility or section</label>
                </div>
              </fieldset>
            )}
            {!program ? null : (home === "unit" || (home === "lab_or_unit" && where === "unit")) ? (
              <UnitPicker key="unit" units={units} year={joined} label={home === "unit" ? "Where did you work?" : "Department, facility or section"}
                defaultId={previous?.unit_id} defaultText={previous?.unit_text} required={program !== "other"}
                hint="Colleagues from the same place can vouch for you. Names change over time: use the one you knew." />
            ) : (
              <>
                <PiPicker key="pi" scientists={scientists}
                  label={home === "class" ? "Lab for your project or dissertation (optional)" : "Your lab (PI)"}
                  defaultId={previous?.scientist_id} defaultName={previous?.pi_name} />
                <p className="mt-1 text-xs text-stone-500">
                  {home === "class"
                    ? "Your class is your home here: classmates from your year can vouch for you, and so can any faculty member who taught you."
                    : <>All current and former RGCB scientists are listed. ✓ means they&apos;re on ReConnect and can approve you directly.</>}
                </p>
              </>
            )}
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={alsoGuide} onChange={(e) => setAlsoGuide(e.target.checked)} className="mt-1" />
              <span>I later became a scientist / guide at RGCB myself <span className="text-stone-500">(you keep this role on your profile and also head your own lab)</span></span>
            </label>
            {alsoGuide && (
              <div className="mt-2 rounded-md bg-stone-50 p-3">
                <PiPicker key="guide" prefix="guide_" scientists={scientists} label="Your own name in the scientist list (or type it)" />
                <p className="mt-1 text-xs text-stone-500">A moderator confirms this after you join, because guides can approve their own students.</p>
              </div>
            )}
          </div>
        )}
        <div>
          <label className="label" htmlFor="phone">Mobile number <span className="font-normal text-stone-400">(optional)</span></label>
          <input id="phone" name="phone" type="tel" inputMode="tel" maxLength={20} className="input"
            defaultValue={previous?.phone ?? ""} placeholder="+91 98765 43210" />
        </div>
        <div>
          <label className="label" htmlFor="whatsapp">WhatsApp number <span className="font-normal text-stone-400">(optional)</span></label>
          {sameWa
            ? <p className="input bg-stone-50 text-stone-500">Same as mobile</p>
            : <input id="whatsapp" name="whatsapp" type="tel" inputMode="tel" maxLength={20} className="input"
                defaultValue={previous?.whatsapp ?? ""} placeholder="+91 98765 43210" />}
          <label className="mt-1 flex items-center gap-2 text-sm">
            <input type="checkbox" name="whatsapp_same" checked={sameWa} onChange={(e) => setSameWa(e.target.checked)} />
            WhatsApp is on my mobile number
          </label>
        </div>
        <p className="-mt-2 text-xs text-stone-500 sm:col-span-2">
          Include the country code. Only moderators see these numbers (they may use them for alumni-network announcements, e.g. a
          WhatsApp group); after you join you choose whether members can see them.
        </p>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="vouchers">People who knew you there <span className="font-normal text-stone-400">(optional)</span></label>
          <input id="vouchers" name="vouchers" maxLength={500} className="input" defaultValue={previous?.vouchers ?? ""}
            placeholder="Classmates, labmates or colleagues, e.g. Anjali R. (PhD 2014), Rahul M. (Accounts)" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="evidence">Comments <span className="font-normal text-stone-400">(optional)</span></label>
          <textarea id="evidence" name="evidence" rows={3} maxLength={1000} className="input" defaultValue={previous?.evidence ?? ""}
            placeholder="Anything you'd like to add, such as your thesis or project title" />
        </div>
        <div className="sm:col-span-2">
          <span className="label">Profile photo <span className="font-normal text-stone-400">(optional)</span></span>
          <AvatarInput name="photo" personName={name} initial={previous?.photo} />
        </div>
      </div>

      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn" disabled={busy}>{busy ? "Saving…" : adminSetup ? "Create my profile" : "Submit application"}</button>
    </form>
  );
}
