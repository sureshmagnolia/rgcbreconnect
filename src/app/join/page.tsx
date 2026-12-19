import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { JoinForm } from "./JoinForm";
import { loadScientists } from "@/lib/scientists";
import { loadUnits } from "@/lib/units";

export const metadata = { title: "Apply to join" };

export default async function JoinPage() {
  const { supabase, user, profile, isAdmin, isVerified, pending } = await getViewer();
  if (!user) redirect("/login");
  // Admins without an alumni profile come here to create one; it is approved as soon as they submit.
  const adminSetup = isAdmin && profile?.status !== "verified";
  if (isVerified && !adminSetup) redirect("/home");
  if (pending?.status === "pending" && !adminSetup) redirect("/pending");
  if (profile?.status === "suspended" && !isAdmin) {
    // A timed suspension that has ended lifts itself here, on their next visit (the daily job also does this).
    const { data: lifted } = await supabase.rpc("lift_expired_suspensions");
    if ((lifted as number) > 0) redirect("/home");
    const { data: s } = await supabase.from("member_suspensions").select("reason, until").eq("user_id", user.id).maybeSingle();
    const until = s?.until ? new Date(s.until).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : null;
    return (
      <div className="card mx-auto max-w-xl space-y-3">
        <h1 className="text-xl font-bold">{s && !s.until ? "Your membership has been removed" : "Your access is paused"}</h1>
        <p className="text-stone-600">
          {until ? <>A moderator has paused your access to RGCB ReConnect until <b>{until}</b>. It returns automatically after that.</>
            : s ? "A moderator has removed your membership of RGCB ReConnect."
            : "A moderator has paused your access to RGCB ReConnect."}
        </p>
        {s?.reason && <p className="rounded-md bg-stone-50 p-3 text-sm"><span className="text-stone-500">Reason:</span> {s.reason}</p>}
        <p className="text-sm text-stone-500">
          This is private: other members have not been told. Nothing you posted has been deleted; it is hidden until you are back.
          If you think this is a mistake, please contact the alumni moderators.
        </p>
      </div>
    );
  }
  const [scientists, units] = await Promise.all([loadScientists(supabase), loadUnits(supabase)]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {adminSetup ? (
        <div>
          <h1 className="text-2xl font-bold">Create your alumni profile</h1>
          <p className="mt-1 text-stone-600">
            As an admin you don&apos;t need endorsements. Fill this in like any other alumni member and your profile
            goes live as soon as you submit. You can add more details on the next page.
          </p>
        </div>
      ) : (
        <div>
          <h1 className="text-2xl font-bold">Apply to join RGCB ReConnect</h1>
          <p className="mt-1 text-stone-600">
            Tell us about your time at RGCB. Your application is shown to existing members, and you get full access
            once people who knew you confirm you: <b>your PI</b>, <b>two classmates or colleagues</b> from your class,
            lab or department, <b>three members</b>, or a moderator.
          </p>
        </div>
      )}
      {pending?.status === "rejected" && !adminSetup && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Your previous application was not approved{pending.reviewer_note ? `: ${pending.reviewer_note}` : "."} You can
          apply again with more detail.
        </p>
      )}
      <JoinForm
        email={user.email ?? ""}
        defaultName={(user.user_metadata?.full_name as string) ?? ""}
        previous={pending?.status === "rejected" || (adminSetup && pending?.status === "pending") ? pending : null}
        adminSetup={adminSetup}
        units={units}
        scientists={scientists}
      />
    </div>
  );
}
