import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { ENDORSEMENTS_NEEDED, PROGRAMS } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import { CopyLink } from "./CopyLink";

export const metadata = { title: "Awaiting endorsements" };

export default async function PendingPage() {
  const { supabase, user, isVerified, pending } = await getViewer();
  if (!user) redirect("/login");
  if (isVerified) redirect("/home");
  if (!pending || pending.status !== "pending") redirect("/join");

  const { data } = await supabase.rpc("my_endorsements");
  const endorsers = (data ?? []) as { endorser: string }[];
  const n = endorsers.length;
  const h = await headers();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="card text-center">
        <div className="flex justify-center"><Avatar src={pending.photo} name={pending.full_name} size={80} /></div>
        <h1 className="mt-3 text-xl font-bold">Thanks, {pending.full_name.split(" ")[0]}!</h1>
        <p className="mt-1 text-sm text-stone-600">
          Your application ({PROGRAMS[pending.program]}{pending.batch_year ? `, ${pending.batch_year}` : ""}
          {pending.pi_name ? `, ${pending.pi_name}` : ""}) is visible to members.
        </p>

        <div className="mt-5">
          <div className="flex justify-center gap-2">
            {Array.from({ length: ENDORSEMENTS_NEEDED }, (_, i) => (
              <span key={i} className={`h-3 w-12 rounded-full ${i < n ? "bg-brand-600" : "bg-stone-200"}`} />
            ))}
          </div>
          <p className="mt-2 text-sm font-medium">{n} of {ENDORSEMENTS_NEEDED} endorsements</p>
          {n > 0 && <p className="text-xs text-stone-500">Vouched for by {endorsers.map((e) => e.endorser).join(", ")}</p>}
        </div>
        <p className="mt-4 text-xs text-stone-500">
          {pending.program === "faculty"
            ? "Scientist applications are verified by a moderator. Endorsements from members help them decide."
            : `You'll get access as soon as ${ENDORSEMENTS_NEEDED} members vouch for you${
                pending.program === "msc" || pending.program === "trainee" ? ", 2 classmates from your year do, a faculty member confirms you"
                : ["technical", "admin_staff", "support"].includes(pending.program) ? ", 2 colleagues from the same department or lab do" : ""
              }${pending.supervisor_id ? `, ${pending.pi_name} confirms you` : ""}, or a moderator approves you.`}
          Refresh this page to check.
        </p>
      </div>

      <div className="card space-y-2 text-sm">
        <h2 className="font-semibold">Speed it up</h2>
        <p className="text-stone-600">Send this link to classmates, labmates or colleagues who are already members:</p>
        <CopyLink url={`${site}/applications#${pending.id}`} />
      </div>
      <p className="text-center text-xs text-stone-500">Signed in as {user.email}</p>
    </div>
  );
}
