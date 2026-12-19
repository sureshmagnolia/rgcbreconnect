import Link from "next/link";
import { timeAgo } from "@/lib/feed";
import { requireVerified } from "@/lib/auth";
import { ENDORSEMENTS_NEEDED, roleLabel } from "@/lib/constants";
import { approveRequest, endorse, endorseAsSupervisor, reapproveRequest, rejectRequest } from "@/app/actions";
import { Avatar } from "@/components/Avatar";
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import type { PendingApplication } from "@/lib/types";

export const metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  const { supabase, profile, isAdmin, isFaculty } = await requireVerified();
  const { data } = await supabase.rpc("pending_applications");
  const apps = (data ?? []) as PendingApplication[];

  // People from my lab or my batch first: they're the ones I'm most likely to recognise.
  const rank = (a: PendingApplication) =>
    (a.names_me_as_supervisor ? -10 : 0) + (a.i_am_colleague ? -5 : 0) +
    (profile?.pi_name && a.pi_name && a.pi_name.toLowerCase() === profile.pi_name.toLowerCase() ? 0 : 2) +
    (profile?.batch_year && a.batch_year && Math.abs(a.batch_year - profile.batch_year) <= 1 ? 0 : 1);
  apps.sort((a, b) => rank(a) - rank(b));

  const { data: recent } = isAdmin
    ? await supabase.from("join_requests").select("id, user_id, full_name, status, reviewer_note, reviewed_at, profile_id")
        .neq("status", "pending").order("reviewed_at", { ascending: false, nullsFirst: false }).limit(15)
    : { data: null };
  // Where someone has several applications (e.g. an old rejected one, then an approved one), show only the latest,
  // and say whether they are a member now, so an old rejection is never mistaken for the current state.
  const seen = new Set<string>();
  const latest = (recent ?? []).filter((r) => (seen.has(r.user_id) ? false : (seen.add(r.user_id), true))).slice(0, 10);
  const memberIds = latest.map((r) => r.user_id);
  const { data: members } = memberIds.length
    ? await supabase.from("profiles").select("id, user_id, status").in("user_id", memberIds)
    : { data: [] };
  const memberOf = new Map((members ?? []).map((m) => [m.user_id, m]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Applications to join</h1>
        <p className="text-sm text-stone-600">
          Vouch for everyone you know was at RGCB; there&apos;s no limit on how many people you can endorse. An
          application is approved when {ENDORSEMENTS_NEEDED} members vouch for it, when 2 classmates (MSc) or 2 colleagues
          from the same department or lab (staff) vouch, when the applicant&apos;s PI confirms them, when a faculty member
          confirms an MSc student or trainee{isAdmin ? ", or when you approve it as a moderator" : ""}.
          Scientist applications are approved by moderators.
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
                        : a.i_am_colleague ? <span className="chip bg-brand-100 text-brand-800">{a.program === "msc" || a.program === "trainee" ? "Your classmate? Your vouch counts double" : "Your colleague? Your vouch counts double"}</span>
                        : sameLab && <span className="chip-brand">Your lab / batch</span>}
                      {a.program === "faculty" && <span className="chip">Scientist: moderator approval</span>}
                    </div>
                    <p>
                      {roleLabel(a.program, a.end_year)}
                      {a.batch_year ? ` · ${a.batch_year}${a.end_year ? `–${a.end_year}` : "–present"}` : ""}
                      {a.unit_name ? ` · ${a.unit_name}` : ""}
                      {a.pi_name ? ` · ${a.pi_name} lab` : ""}{a.supervisor_id ? " ✓" : ""}
                      {a.division ? ` · ${a.division}` : ""}
                    </p>
                    {a.vouchers && <p><span className="text-stone-500">People who knew them:</span> {a.vouchers}</p>}
                    {a.evidence && <p className="whitespace-pre-line text-stone-700"><span className="text-stone-500">Comments:</span> {a.evidence}</p>}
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
                      <ConfirmButton className="btn w-full bg-amber-600 hover:bg-amber-700" icon="🎓"
                        title={`Approve ${a.full_name} as your student?`}
                        message="They become a verified member straight away, and you are recorded as their supervisor."
                        confirmLabel="Approve my student">
                        {a.names_me_as_supervisor ? "Confirm my student: approve" : "This is my student: approve"}
                      </ConfirmButton>
                    </form>
                  )}
                  <form action={endorse}>
                    <input type="hidden" name="id" value={a.id} />
                    {a.endorsed_by_me ? (
                      <><input type="hidden" name="withdraw" value="1" />
                      <ConfirmButton className="btn-ghost w-full" tone="warning"
                        title={`Withdraw your endorsement of ${a.full_name}?`} message="You can endorse them again later." confirmLabel="Withdraw">✓ You vouched · withdraw</ConfirmButton></>
                    ) : (
                      <button className="btn w-full">I know them: endorse</button>
                    )}
                  </form>
                  {isAdmin && (
                    <div className="space-y-2 border-t border-stone-100 pt-3">
                      <form action={approveRequest} className="space-y-2">
                        <input type="hidden" name="id" value={a.id} />
                        <input name="note" className="input" placeholder="Moderator note (optional)" />
                        <ConfirmButton className="btn w-full" icon="✅"
                          title={`Approve ${a.full_name}?`}
                          message="They become a verified member straight away and get a welcome email."
                          confirmLabel="Approve">✓ Approve now</ConfirmButton>
                      </form>
                      <details className="text-sm">
                        <summary className="cursor-pointer text-center text-red-700">Reject…</summary>
                        <form action={rejectRequest} className="mt-2 space-y-2">
                          <input type="hidden" name="id" value={a.id} />
                          <input type="hidden" name="confirm" value="reject" />
                          <input name="note" className="input" placeholder="Reason (optional, shown to them)" />
                          <ConfirmButton className="btn-ghost w-full text-red-700" tone="danger" icon="❌"
                            title={`Reject ${a.full_name}'s application?`}
                            message="They'll see it was not approved (with your reason, if you gave one) and can apply again. If it was a mistake, you can approve them later from Recently decided."
                            confirmLabel="Reject">Reject {a.full_name.split(" ")[0]}</ConfirmButton>
                        </form>
                      </details>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {latest.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Recently decided</h2>
          <ul className="card divide-y divide-stone-100 p-0 text-sm">
            {latest.map((r) => {
              const m = memberOf.get(r.user_id);
              return (
                <li key={r.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-2">
                  <span>
                    {m ? <Link href={`/members/${m.id}`} className="font-medium hover:text-brand-700">{r.full_name}</Link> : <span className="font-medium">{r.full_name}</span>}
                    {m?.status === "verified" && <span className="chip-brand ml-2">Member now</span>}
                    {m?.status === "suspended" && <span className="chip ml-2 bg-red-100 text-red-700">Suspended</span>}
                  </span>
                  <span className="text-right text-stone-500">
                    <span className={r.status === "approved" ? "font-medium text-brand-700" : "font-medium text-red-600"}>
                      {r.status === "approved" ? "✅ Approved" : "❌ Not approved"}
                    </span>
                    {r.reviewer_note ? ` · ${r.reviewer_note}` : ""}
                    {r.reviewed_at ? ` · ${timeAgo(r.reviewed_at)}` : ""}
                  </span>
                  {r.status === "rejected" && !m && (
                    <form action={reapproveRequest} className="w-full text-right">
                      <input type="hidden" name="id" value={r.id} />
                      <ConfirmButton className="text-xs font-medium text-brand-700 underline" icon="♻️"
                        title={`Approve ${r.full_name} after all?`} message="Their rejection is undone: they become a verified member and get a welcome email."
                        confirmLabel="Approve">Rejected by mistake? Approve now</ConfirmButton>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-xs text-stone-500">Latest decision per person. Full history: Admin → Audit log.</p>
        </section>
      )}
      {isAdmin && (
        <p className="text-xs text-stone-500">
          Super admins manage the admin team on the <a href="/admin?tab=admins" className="underline">Admin page</a>.
        </p>
      )}
    </div>
  );
}
