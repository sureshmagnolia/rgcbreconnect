import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { JoinForm } from "./JoinForm";
import type { FacultyEntry } from "@/lib/types";

export const metadata = { title: "Apply to join" };

export default async function JoinPage() {
  const { supabase, user, isVerified, pending } = await getViewer();
  if (!user) redirect("/login");
  if (isVerified) redirect("/directory");
  if (pending?.status === "pending") redirect("/pending");

  const { data: faculty } = await supabase.rpc("faculty_directory");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Apply to join RGCB ReConnect</h1>
        <p className="mt-1 text-stone-600">
          Tell us about your time at RGCB. Your application is shown to existing members. Once{" "}
          <b>three of them vouch for you</b>, your <b>PI confirms you</b> as their student, or a moderator
          approves you, you get full access.
        </p>
      </div>
      {pending?.status === "rejected" && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Your previous application was not approved{pending.reviewer_note ? `: ${pending.reviewer_note}` : "."} You can
          apply again with more detail.
        </p>
      )}
      <JoinForm
        email={user.email ?? ""}
        defaultName={(user.user_metadata?.full_name as string) ?? ""}
        previous={pending?.status === "rejected" ? pending : null}
        faculty={(faculty ?? []) as FacultyEntry[]}
      />
    </div>
  );
}
