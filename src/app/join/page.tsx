import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { JoinForm } from "./JoinForm";

export const metadata = { title: "Join" };

export default async function JoinPage() {
  const { user, isVerified, pending } = await getViewer();
  if (!user) redirect("/login");
  if (isVerified) redirect("/directory");
  if (pending?.status === "pending") redirect("/pending");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Join RGCB ReConnect</h1>
        <p className="mt-1 text-stone-600">
          Many alumni are already listed from public batch records. Search for yourself first. If you are not
          there, fill in your details and a moderator will verify you.
        </p>
      </div>
      {pending?.status === "rejected" && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Your previous request was not approved{pending.reviewer_note ? `: ${pending.reviewer_note}` : "."} You can
          submit again with more detail.
        </p>
      )}
      <JoinForm defaultName={(user.user_metadata?.full_name as string) ?? ""} />
    </div>
  );
}
