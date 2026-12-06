"use client";
import { useActionState } from "react";
import { createOpportunity } from "@/app/actions";
import { OPPORTUNITY_TYPES } from "@/lib/constants";

export function OpportunityForm() {
  const [state, action, busy] = useActionState(createOpportunity, {});
  return (
    <form action={action} className="card grid gap-4 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor="type">Type</label>
        <select id="type" name="type" required className="input" defaultValue="">
          <option value="" disabled>Select…</option>
          {Object.entries(OPPORTUNITY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="deadline">Deadline</label>
        <input id="deadline" name="deadline" type="date" className="input" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="title">Title</label>
        <input id="title" name="title" required maxLength={200} className="input" placeholder="Postdoc in host–pathogen proteomics" />
      </div>
      <div>
        <label className="label" htmlFor="organization">Institution / company</label>
        <input id="organization" name="organization" required className="input" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor="location">City</label>
          <input id="location" name="location" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="country">Country</label>
          <input id="country" name="country" className="input" />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="description">Description</label>
        <textarea id="description" name="description" required rows={6} maxLength={5000} className="input"
          placeholder="What the role involves, who should apply, funding, how to reach you…" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="apply_url">Link to full advert (optional)</label>
        <input id="apply_url" name="apply_url" type="url" className="input" placeholder="https://" />
      </div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="can_refer" /> I can give an internal referral or put in a word for RGCB alumni
      </label>
      {state.error && <p className="text-sm text-red-600 sm:col-span-2">{state.error}</p>}
      <div className="sm:col-span-2"><button className="btn" disabled={busy}>{busy ? "Posting…" : "Post"}</button></div>
    </form>
  );
}
