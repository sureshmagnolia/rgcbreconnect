import { requireVerified } from "@/lib/auth";
import { ProfileForm } from "./ProfileForm";

export const metadata = { title: "My profile" };

export default async function ProfilePage() {
  const { supabase, profile } = await requireVerified();
  if (!profile) {
    return <p className="card">Moderator accounts without an alumni profile have nothing to edit here.</p>;
  }
  const { data: contact } = await supabase.from("profile_contacts")
    .select("email, show_email").eq("profile_id", profile.id).maybeSingle();
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-4 text-2xl font-bold">My profile</h1>
      <ProfileForm p={profile} email={contact?.email ?? null} showEmail={contact?.show_email ?? false} />
    </div>
  );
}
