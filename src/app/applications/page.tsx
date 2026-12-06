import { requireVerified } from "@/lib/auth";
import { ENDORSEMENTS_NEEDED, PROGRAMS } from "@/lib/constants";
import { endorse, endorseAsSupervisor, reviewRequest } from "@/app/actions";
import { Avatar } from "@/components/Avatar";
import type { PendingApplication } from "@/lib/types";

export const metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  const { supabase, profile, isAdmin, isFaculty } = await requireVerified();
  const { data } = await supabase.rpc("pending_applications");
  const apps = (data ?? []) as PendingApplication[];

  // People from my lab or my batch first: they're the ones I'm most likely to recognise.
  const rank = (a: PendingApplication) =>
    (a.names_me_as_supervisor ? -10 : 0) +
    (profile?.pi_name && a.pi_name && a.pi_name.toLowerCase() === profile.pi_name.toLowerCase() ? 0 : 2) +
    (profile?.batch_year && a.batch_year && Math.abs(a.batch_year - profile.batch_year) <= 1 ? 0 : 1);
  apps.sort((a, b) => rank(a) - rank(b));

  const { data: recent } = isAdmin
    ? await supabase.from("join_requests").select("id, full_name, status, reviewer_note, reviewed_at")
        .neq("status", "pending").order("reviewed_at", { ascending: false }).limit(10)
    : { data: null };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Applications to join</h1>
        <p className="text-sm text-stone-600">
          Vouch for everyone you know was at RGCB; there&apos;s no limit on how many people you can endorse. An
          application is approved when {ENDORSEMENTS_NEEDED} members endorse it, when the applicant&apos;s PI confirms them
          {isAdmin ? ", or when you approve it as a moderator" : ""}. Faculty applications are approved by moderators.
        </p>
      </div>

      {apps.length === 0 ? (
        <p className="card text-stone-500">No one is waiting right now.</p>
      ) : (
        <ul className="space-y-4">
          {apps.map((a) => {
            const sameLab = rank(a) < 2;
            return (
              <li key={a.id} id={a.id} className="card grid scroll-mt-4 gap-4 target:ring-2 target:ring-brand-500 md:grid-cols-[1fr_260px]">
                <div className="flex gap-4">
                  <Avatar src={a.photo} name={a.full_name} size={64} />
                  <div className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold">{a.full_name}</h2>
                      {a.names_me_as_supervisor
                        ? <span className="chip bg-amber-100 text-amber-800">Names you as supervisor</span>
                        : sameLab && <span className="chip-brand">Your lab / batch</span>}
                      {a.program === "faculty" && <span className="chip">Faculty: moderator approval</span>}
                    </div>
                    <p>
                      {PROGRAMS[a.program]}
                      {a.batch_year ? ` · ${a.batch_year}${a.end_year ? `–${a.end_year}` : "–present"}` : ""}
                      {a.pi_name ? ` · ${a.pi_name} lab` : ""}{a.supervisor_id ? " ✓" : ""}
                      {a.division ? ` · ${a.division}` : ""}
                    </p>
                    {a.vouchers && <p><span className="text-stone-500">Can vouch:</span> {a.vouchers}</p>}
                    {a.evidence && <p className="whitespace-pre-line text-stone-700">{a.evidence}</p>}
                    {isAdmin && a.email && <p className="text-stone-500">Google account: {a.email}</p>}
                    <p className="text-xs text-stone-400">Applied {new Date(a.created_at).toLocaleDateString("en-IN")}</p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex gap-1">
                      {Array.from({ length: ENDORSEMENTS_NEEDED }, (_, i) => (
                        <span key={i} className={`h-2 flex-1 rounded-full ${i < a.endorsement_count ? "bg-brand-600" : "bg-stone-200"}`} />
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {a.endorsement_count}/{ENDORSEMENTS_NEEDED} endorsements
                      {a.endorsers.length > 0 && ` · ${a.endorsers.join(", ")}`}
                    </p>
                  </div>
                  {isFaculty && a.program !== "faculty" && (!a.supervisor_id || a.names_me_as_supervisor) && (
                    <form action={endorseAsSupervisor}>
                      <input type="hidden" name="id" value={a.id} />
                      <button className="btn w-full bg-amber-600 hover:bg-amber-700">
                        {a.names_me_as_supervisor ? "Confirm my student: approve" : "This is my student: approve"}
                      </button>
                    </form>
                  )}
                  <form action={endorse}>
                    <input type="hidden" name="id" value={a.id} />
                    {a.endorsed_by_me ? (
                      <button name="withdraw" value="1" className="btn-ghost w-full">✓ You vouched · withdraw</button>
                    ) : (
                      <button className="btn w-full">I know them: endorse</button>
                    )}
                  </form>
                  {isAdmin && (
                    <form action={reviewRequest} className="space-y-2 border-t border-stone-100 pt-3">
                      <input type="hidden" name="id" value={a.id} />
                      <input name="note" className="input" placeholder="Moderator note (optional)" />
                      <div className="flex gap-2">
                        <button name="decision" value="approve" className="btn-ghost flex-1 text-brand-700">Approve now</button>
                        <button name="decision" value="reject" className="btn-ghost flex-1 text-red-700">Reject</button>
                      </div>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {recent && recent.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Recently decided</h2>
          <ul className="card divide-y divide-stone-100 p-0 text-sm">
            {recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-4 px-4 py-2">
                <span>{r.full_name}</span>
                <span className="text-right text-stone-500">
                  <span className={r.status === "approved" ? "text-brand-700" : "text-red-600"}>{r.status}</span>
                  {r.reviewer_note ? ` · ${r.reviewer_note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {isAdmin && (
        <p className="text-xs text-stone-500">
          Add moderators in the Supabase SQL editor:{" "}
          <code>insert into admins (user_id) select id from auth.users where email = &apos;…&apos;;</code>
        </p>
      )}
    </div>
  );
}
