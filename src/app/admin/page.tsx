import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";
import { reviewRequest } from "@/app/actions";
import type { JoinRequest, Profile } from "@/lib/types";

export const metadata = { title: "Moderation" };

export default async function AdminPage() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("join_requests").select("*")
    .eq("status", "pending").order("created_at");
  const requests = (data ?? []) as JoinRequest[];

  const claimIds = requests.map((r) => r.profile_id).filter(Boolean) as string[];
  const { data: claimed } = claimIds.length
    ? await supabase.from("profiles").select("*").in("id", claimIds)
    : { data: [] };
  const roster = new Map(((claimed ?? []) as Profile[]).map((p) => [p.id, p]));

  const { data: recent } = await supabase.from("join_requests").select("id, full_name, status, reviewed_at")
    .neq("status", "pending").order("reviewed_at", { ascending: false }).limit(10);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Verification queue</h1>
        <p className="text-sm text-stone-600">
          Check each person against batch lists, a labmate&apos;s word, or an RGCB-affiliated publication before approving.
        </p>
      </div>

      {requests.length === 0 ? (
        <p className="card text-stone-500">No pending requests. 🎉</p>
      ) : (
        <ul className="space-y-4">
          {requests.map((r) => {
            const rec = r.profile_id ? roster.get(r.profile_id) : null;
            return (
              <li key={r.id} className="card grid gap-4 md:grid-cols-[1fr_280px]">
                <div className="space-y-1 text-sm">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold">{r.full_name}</h2>
                    {rec ? <span className="chip-brand">Claiming roster record</span> : <span className="chip">New profile</span>}
                  </div>
                  <p>{PROGRAMS[r.program]}{r.batch_year ? ` · ${r.batch_year}` : ""}{r.end_year ? `–${r.end_year}` : ""}
                    {r.pi_name ? ` · PI: ${r.pi_name}` : ""}{r.division ? ` · ${r.division}` : ""}</p>
                  <p className="text-stone-500">Sign-in email: {r.email ?? "—"} · submitted {new Date(r.created_at).toLocaleString("en-IN")}</p>
                  {rec && (
                    <p className="rounded bg-stone-50 p-2 text-stone-600">
                      Roster says: <b>{rec.full_name}</b> · {PROGRAMS[rec.program]}{rec.batch_year ? ` · ${rec.batch_year}` : ""}
                      {rec.pi_name ? ` · ${rec.pi_name}` : ""}
                    </p>
                  )}
                  {r.evidence && <p className="whitespace-pre-line rounded bg-amber-50 p-2">{r.evidence}</p>}
                </div>
                <form action={reviewRequest} className="space-y-2">
                  <input type="hidden" name="id" value={r.id} />
                  <input name="note" className="input" placeholder="Note to applicant (optional)" />
                  <div className="flex gap-2">
                    <button name="decision" value="approve" className="btn flex-1">Approve</button>
                    <button name="decision" value="reject" className="btn-ghost flex-1 text-red-700">Reject</button>
                  </div>
                </form>
              </li>
            );
          })}
        </ul>
      )}

      {recent && recent.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Recently reviewed</h2>
          <ul className="card divide-y divide-stone-100 p-0 text-sm">
            {recent.map((r) => (
              <li key={r.id} className="flex justify-between px-4 py-2">
                <span>{r.full_name}</span>
                <span className={r.status === "approved" ? "text-brand-700" : "text-red-600"}>{r.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-stone-500">
        Add moderators in the Supabase SQL editor: <code>insert into admins (user_id) values (&apos;…&apos;);</code>
        {" "}· <Link href="/directory" className="underline">Back to directory</Link>
      </p>
    </div>
  );
}
