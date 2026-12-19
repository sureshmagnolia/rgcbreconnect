"use client";
import { useActionState } from "react";
import { updateProfile } from "@/app/actions";
import { HELP_WITH, homeKind, roleLabel } from "@/lib/constants";
import type { Unit } from "@/lib/units";
import { UnitPicker } from "@/components/UnitPicker";
import type { Profile, Scientist } from "@/lib/types";
import { PiPicker } from "@/components/PiPicker";
import { CountryPicker } from "@/components/CountryPicker";
import { useState } from "react";
import { AvatarInput } from "@/components/AvatarInput";
import { EditLockBar, useEditLock } from "@/components/confirm/EditLock";

function Field({ name, label, d, type = "text", span, placeholder }:
  { name: string; label: string; d?: string | number | null; type?: string; span?: boolean; placeholder?: string }) {
  return (
    <div className={span ? "sm:col-span-2" : ""}>
      <label className="label" htmlFor={name}>{label}</label>
      <input id={name} name={name} type={type} defaultValue={d ?? ""} className="input" placeholder={placeholder ?? " "} />
    </div>
  );
}

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export type Contact = { phone: string | null; whatsapp: string | null; showPhone: boolean; coffee: boolean };

export function ProfileForm({ p, email, showEmail, birthday, scientists, units, contact }:
  { p: Profile; scientists: Scientist[]; units: Unit[]; contact: Contact; email: string | null; showEmail: boolean; birthday: { day: number | null; month: number | null; visible: boolean } }) {
  const [state, action, busy] = useActionState(updateProfile, {});
  const [sameWa, setSameWa] = useState(!contact.whatsapp || contact.whatsapp === contact.phone);
  const lock = useEditLock(state);
  const home = homeKind(p.program);
  return (
    <form action={action} onInput={lock.touch} onChange={lock.touch} className="space-y-6">
      <EditLockBar lock={lock} busy={busy} label="profile" state={state} />
      {/* key: Cancel remounts the fields with their saved values. disabled: read-only until Edit. */}
      {(() => { const { key, className, ...fs } = lock.fieldset(); return (
      <fieldset key={key} {...fs} className={`space-y-6 ${className}`}>
      <section className="card">
        <h2 className="mb-3 font-semibold">Photo</h2>
        <AvatarInput name="avatar" initial={p.avatar} personName={p.full_name} />
      </section>
      <section className="card grid gap-4 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Time at RGCB <span className="font-normal text-stone-500">· {roleLabel(p.program, p.end_year)}</span></h2>
        <Field name="full_name" label="Full name" d={p.full_name} />
        <Field name="title" label="Title, if you use one (e.g. Dr., Prof.)" d={p.title} />
        <Field name="batch_year" label="Year joined" d={p.batch_year} type="number" />
        <Field name="end_year" label="Year left" d={p.end_year} type="number" />
        {home !== "unit" && home !== "self" && (
          <div className="sm:col-span-2">
            <PiPicker scientists={scientists}
              label={home === "class" ? "Lab for your project or dissertation (optional)" : home === "lab_or_unit" ? "Lab, if you worked in one" : "PI / Lab (your lab family)"}
              defaultId={p.scientist_id} defaultName={p.pi_name} />
          </div>
        )}
        {(home === "unit" || home === "lab_or_unit" || p.unit_id || p.unit_text) && (
          <div className="sm:col-span-2">
            <UnitPicker units={units} year={p.batch_year} label="Department, facility or section"
              defaultId={p.unit_id} defaultText={p.unit_text} />
          </div>
        )}
        {home !== "unit" && (
          <div>
            <label className="label" htmlFor="division">Research division</label>
            <input id="division" name="division" maxLength={120} defaultValue={p.division ?? ""} className="input"
              placeholder="e.g. Cancer Research, Neurobiology" />
          </div>
        )}
        {home !== "unit" && <Field name="thesis_title" label="Thesis / project title" d={p.thesis_title} span />}
      </section>

      <section className="card grid gap-4 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Now</h2>
        <Field name="current_position" label="Position" d={p.current_position} placeholder="Postdoctoral Fellow" />
        <Field name="current_org" label="Institution / company" d={p.current_org} placeholder="EMBL Heidelberg" />
        <Field name="city" label="City" d={p.city} />
        <CountryPicker defaultValue={p.country} />
        <Field name="keywords" label="Research keywords & techniques (comma-separated)" d={p.keywords.join(", ")} span
          placeholder="single-cell RNA-seq, Plasmodium, CRISPR screens, flow cytometry" />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="bio">About</label>
          <textarea id="bio" name="bio" rows={4} maxLength={2000} defaultValue={p.bio ?? ""} className="input" placeholder=" " />
        </div>
        <Field name="orcid" label="ORCID iD" d={p.orcid} placeholder="0000-0002-1825-0097" />
        <Field name="linkedin_url" label="LinkedIn URL" d={p.linkedin_url} />
        <Field name="website_url" label="Lab / personal website" d={p.website_url} span />
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Mentorship & relocation desk</h2>
        <div>
          <p className="label">Happy to help others with</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {Object.entries(HELP_WITH).map(([k, v]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="help_with" value={k} defaultChecked={p.help_with?.includes(k)} /> {v}
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="mentor_applications" defaultChecked={p.mentor_applications} />
          I&apos;m open to reviewing SOPs and fellowship applications
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="can_refer" defaultChecked={p.can_refer} />
          I can give internal referrals at my organization
        </label>
        <Field name="mentor_relocation" label="I can advise people moving to (comma-separated)"
          d={p.mentor_relocation.join(", ")} placeholder="Germany, Boston, Bengaluru" />
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">🎂 Birthday</h2>
        <p className="text-sm text-stone-600">Day and month only, never the year. Your RGCB family can send you wishes on the day.</p>
        <div className="flex gap-2">
          <select name="birth_day" defaultValue={birthday.day ?? ""} className="input max-w-24" aria-label="Day">
            <option value="">Day</option>
            {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </select>
          <select name="birth_month" defaultValue={birthday.month ?? ""} className="input max-w-44" aria-label="Month">
            <option value="">Month</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="birthday_visible" defaultChecked={birthday.visible} />
          Show my birthday to members (otherwise only you get a birthday greeting)
        </label>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">📱 Mobile & WhatsApp <span className="font-normal text-stone-500">(optional)</span></h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="phone">Mobile number</label>
            <input id="phone" name="phone" type="tel" inputMode="tel" maxLength={20} defaultValue={contact.phone ?? ""}
              className="input" placeholder="+91 98765 43210" />
          </div>
          <div>
            <label className="label" htmlFor="whatsapp">WhatsApp number</label>
            {sameWa ? (
              <p className="input bg-stone-50 text-stone-500">Same as mobile</p>
            ) : (
              <input id="whatsapp" name="whatsapp" type="tel" inputMode="tel" maxLength={20} defaultValue={contact.whatsapp ?? ""}
                className="input" placeholder="+91 98765 43210" />
            )}
            <label className="mt-1 flex items-center gap-2 text-sm">
              <input type="checkbox" name="whatsapp_same" checked={sameWa} onChange={(e) => setSameWa(e.target.checked)} />
              WhatsApp is on my mobile number
            </label>
          </div>
        </div>
        <p className="text-xs text-stone-500">Include the country code, e.g. +91 for India.</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="show_phone" defaultChecked={contact.showPhone} />
          Show my numbers to verified members (otherwise only moderators can see them)
        </label>
      </section>

      <section id="coffee" className="card scroll-mt-20 space-y-2">
        <h2 className="font-semibold">☕ Coffee roulette</h2>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="coffee_opt_in" defaultChecked={contact.coffee} className="mt-1" />
          <span>Pair me with a random RGCB alum for a 20-minute video chat each month. On the 1st we both get an
            introduction email, and replying to it reaches the other person directly (so they see your email). Uncheck any time to stop.</span>
        </label>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Privacy</h2>
        <p className="text-sm text-stone-600">Your email on file: <b>{email ?? "none"}</b></p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="show_email" defaultChecked={showEmail} />
          Show my email to verified members (otherwise they can only reach me through the message relay)
        </label>
      </section>

      </fieldset>); })()}
      <EditLockBar lock={lock} busy={busy} label="profile" compact />
    </form>
  );
}
