"use client";
import { useActionState, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { submitJoinRequest } from "@/app/actions";
import { DIVISIONS, PROGRAMS } from "@/lib/constants";
import type { Program } from "@/lib/types";

type Hit = { id: string; full_name: string; program: Program; batch_year: number | null; pi_name: string | null };

export function JoinForm({ defaultName }: { defaultName: string }) {
  const [q, setQ] = useState(defaultName);
  const [hits, setHits] = useState<Hit[]>([]);
  const [claim, setClaim] = useState<Hit | null>(null);
  const [state, action, busy] = useActionState(submitJoinRequest, {});

  useEffect(() => {
    if (q.trim().length < 3 || claim) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await createClient().rpc("search_roster", { q: q.trim() });
      setHits((data as Hit[]) ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [q, claim]);

  return (
    <form action={action} className="card space-y-5">
      <section>
        <label className="label" htmlFor="full_name">Your full name (as at RGCB)</label>
        <input id="full_name" name="full_name" required className="input" value={claim?.full_name ?? q}
          readOnly={!!claim} onChange={(e) => setQ(e.target.value)} />
        {claim ? (
          <div className="mt-2 flex items-center justify-between rounded-md bg-brand-50 p-3 text-sm">
            <span>Claiming roster record: <b>{claim.full_name}</b> · {PROGRAMS[claim.program]}
              {claim.batch_year ? ` · ${claim.batch_year}` : ""}{claim.pi_name ? ` · ${claim.pi_name}` : ""}</span>
            <button type="button" className="text-brand-700 underline" onClick={() => setClaim(null)}>Not me</button>
            <input type="hidden" name="profile_id" value={claim.id} />
          </div>
        ) : hits.length > 0 && (
          <ul className="mt-2 divide-y divide-stone-100 rounded-md border border-stone-200">
            <li className="bg-stone-50 px-3 py-1.5 text-xs text-stone-500">Is one of these you?</li>
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => setClaim(h)}
                  className="w-full px-3 py-2 text-left text-sm hover:bg-brand-50">
                  <b>{h.full_name}</b> · {PROGRAMS[h.program]}{h.batch_year ? ` · ${h.batch_year}` : ""}
                  {h.pi_name ? ` · ${h.pi_name}` : ""}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="program">Program at RGCB</label>
          <select id="program" name="program" required className="input" defaultValue={claim?.program ?? ""} key={claim?.id}>
            <option value="" disabled>Select…</option>
            {Object.entries(PROGRAMS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="division">Research division</label>
          <input id="division" name="division" list="divisions" className="input" />
          <datalist id="divisions">{DIVISIONS.map((d) => <option key={d} value={d} />)}</datalist>
        </div>
        <div>
          <label className="label" htmlFor="batch_year">Year you joined</label>
          <input id="batch_year" name="batch_year" type="number" min={1990} max={2100} className="input"
            defaultValue={claim?.batch_year ?? ""} key={`b${claim?.id}`} />
        </div>
        <div>
          <label className="label" htmlFor="end_year">Year you left</label>
          <input id="end_year" name="end_year" type="number" min={1990} max={2100} className="input" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="pi_name">PI / Lab</label>
          <input id="pi_name" name="pi_name" className="input" defaultValue={claim?.pi_name ?? ""} key={`p${claim?.id}`} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="evidence">Anything that helps a moderator verify you</label>
          <textarea id="evidence" name="evidence" rows={3} className="input"
            placeholder="Thesis title, a labmate or batchmate who can vouch for you, a publication with an RGCB affiliation…" />
        </div>
      </div>

      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn" disabled={busy}>{busy ? "Submitting…" : claim ? "Claim this profile" : "Request to join"}</button>
    </form>
  );
}
