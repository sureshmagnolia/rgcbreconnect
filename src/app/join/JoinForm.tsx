"use client";
import { useActionState, useState } from "react";
import { submitJoinRequest } from "@/app/actions";
import { PROGRAMS } from "@/lib/constants";
import type { JoinRequest, Scientist } from "@/lib/types";
import { PiPicker } from "@/components/PiPicker";
import { AvatarInput } from "@/components/AvatarInput";

export function JoinForm({ email, defaultName, previous, scientists, adminSetup }:
  { email: string; defaultName: string; previous: JoinRequest | null; scientists: Scientist[]; adminSetup?: boolean }) {
  const [state, action, busy] = useActionState(submitJoinRequest, {});
  const [name, setName] = useState(previous?.full_name ?? defaultName);
  const [program, setProgram] = useState<string>(previous?.program ?? "");
  const isFaculty = program === "faculty";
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
          <label className="label" htmlFor="program">Your role at RGCB</label>
          <select id="program" name="program" required className="input" value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="" disabled>Select…</option>
            {Object.entries(PROGRAMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="division">Research division</label>
          <input id="division" name="division" maxLength={120} className="input" defaultValue={previous?.division ?? ""}
            placeholder="e.g. Cancer Research, Neurobiology" />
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
          <div className="space-y-2 sm:col-span-2">
            <PiPicker key="self" mode="self" scientists={scientists} label="Which RGCB scientist are you?"
              defaultId={previous?.scientist_id} />
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              Faculty accounts can approve their own students, so moderators verify every faculty application
              personally. Member endorsements help, but they don&apos;t approve a faculty application on their own.
            </p>
          </div>
        ) : (
          <div className="sm:col-span-2">
            <PiPicker key="pi" scientists={scientists} label="Your PI / Lab"
              defaultId={previous?.scientist_id} defaultName={previous?.pi_name} />
            <p className="mt-1 text-xs text-stone-500">
              All current and former RGCB scientists are listed. ✓ means they&apos;re on ReConnect and can approve you directly.
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={alsoGuide} onChange={(e) => setAlsoGuide(e.target.checked)} className="mt-1" />
              <span>I later became a scientist / guide at RGCB myself <span className="text-stone-500">(you stay in your PI&apos;s lab family and also head your own lab)</span></span>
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
          <label className="label" htmlFor="vouchers">Labmates or batchmates <span className="font-normal text-stone-400">(optional)</span></label>
          <input id="vouchers" name="vouchers" maxLength={500} className="input" defaultValue={previous?.vouchers ?? ""}
            placeholder="e.g. Anjali R. (PhD 2014), Rahul M. (MSc 2016)" />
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
