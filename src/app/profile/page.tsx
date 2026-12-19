import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { loadScientists } from "@/lib/scientists";
import { loadUnits } from "@/lib/units";
import { ProfileForm } from "./ProfileForm";
import { DeleteAccount } from "./DeleteAccount";
import { GuideSection } from "./GuideSection";
import { JourneySection } from "./JourneySection";
import { RoleReview } from "@/components/RoleReview";

export const metadata = { title: "My profile" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { welcome } = await searchParams;
  const { supabase, profile } = await requireVerified();
  if (!profile) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="card space-y-3">
          <h1 className="text-xl font-bold">Create your alumni profile</h1>
          <p className="text-stone-600">
            You&apos;re an admin, but you don&apos;t have an alumni profile yet. Add one like any other member so
            batchmates can find you, see your birthday and connect. As an admin, it goes live straight away.
          </p>
          <Link href="/join" className="btn">Create my profile</Link>
        </div>
        <form action="/auth/signout" method="post"><button className="btn-ghost w-full">Sign out</button></form>
        <DeleteAccount />
      </div>
    );
  }
  const [{ data: contact }, scientists, units] = await Promise.all([
    supabase.from("profile_contacts")
      .select("email, show_email, birth_day, birth_month, birthday_visible, phone, whatsapp, show_phone, coffee_opt_in").eq("profile_id", profile.id).maybeSingle(),
    loadScientists(supabase),
    loadUnits(supabase),
  ]);
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">My profile</h1>
        <form action="/auth/signout" method="post" className="md:hidden"><button className="btn-ghost py-1.5">Sign out</button></form>
      </div>
      {welcome && (
        <p className="mb-4 rounded-md bg-brand-50 p-3 text-sm text-brand-900">
          🎉 Your alumni profile is live. Add your birthday, current role and city so the people you knew can find you.
        </p>
      )}
      {profile.role_review && <div className="mb-4"><RoleReview current={profile.program} year={profile.batch_year} units={units} /></div>}
      <ProfileForm p={profile} scientists={scientists} units={units}
        contact={{ phone: contact?.phone ?? null, whatsapp: contact?.whatsapp ?? null, showPhone: contact?.show_phone ?? false, coffee: contact?.coffee_opt_in ?? false }} email={contact?.email ?? null} showEmail={contact?.show_email ?? false}
        birthday={{ day: contact?.birth_day ?? null, month: contact?.birth_month ?? null, visible: contact?.birthday_visible ?? true }} />
      <JourneySection supabase={supabase} profile={profile} scientists={scientists} units={units} />
      <GuideSection supabase={supabase} profile={profile} scientists={scientists} />
      <div className="mt-10"><DeleteAccount /></div>
    </div>
  );
}
