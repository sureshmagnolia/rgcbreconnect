import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";

export const metadata = { title: "Awaiting verification" };

export default async function PendingPage() {
  const { user, isVerified, pending } = await getViewer();
  if (!user) redirect("/login");
  if (isVerified) redirect("/directory");
  if (!pending || pending.status !== "pending") redirect("/join");

  return (
    <div className="mx-auto max-w-lg card text-center">
      <h1 className="text-xl font-bold">Thanks, {pending.full_name.split(" ")[0]}!</h1>
      <p className="mt-2 text-stone-600">
        Your request ({PROGRAMS[pending.program]}{pending.batch_year ? `, ${pending.batch_year}` : ""}) is with the
        moderators. You will get full access once they verify you, usually within a few days.
      </p>
      <p className="mt-4 text-xs text-stone-500">Signed in as {user.email}</p>
    </div>
  );
}
