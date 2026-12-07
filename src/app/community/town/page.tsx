import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { todayIST } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import { ActionForm } from "@/components/ActionForm";
import { CountryPicker } from "@/components/CountryPicker";
import { addTrip, deleteTrip } from "@/app/community-actions";

export const metadata = { title: "I'm in town" };

type Trip = { id: string; author_id: string; city: string; country: string | null; starts_on: string; ends_on: string; note: string | null };
const d = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default async function Town() {
  const { supabase, user, profile, isAdmin } = await requireVerified();
  const today = todayIST();
  const { data } = await supabase.from("trips").select("*").gte("ends_on", today).order("starts_on").limit(100);
  const trips = (data ?? []) as Trip[];
  const ids = [...new Set(trips.map((t) => t.author_id))];
  const { data: people } = ids.length
    ? await supabase.from("profiles").select("id, user_id, full_name, avatar, batch_year, city").in("user_id", ids)
    : { data: [] };
  const who = new Map((people ?? []).map((p) => [p.user_id, p]));
  const myCity = profile?.city?.trim().toLowerCase();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">✈️ I&apos;m in town</h1>
        <p className="text-stone-600">Travelling for a conference, interview or holiday? Tell us where and when. Alumni who live there get a heads-up, and coffee often follows.</p>
      </div>

      <section className="card">
        <h2 className="mb-3 font-semibold">Share a trip</h2>
        <ActionForm action={addTrip} submit="Post my trip" busyLabel="Posting…">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="city">City</label><input id="city" name="city" required maxLength={80} className="input" placeholder="Boston" /></div>
            <CountryPicker />
            <div><label className="label" htmlFor="starts_on">From</label><input id="starts_on" name="starts_on" type="date" min={today} required className="input" /></div>
            <div><label className="label" htmlFor="ends_on">To</label><input id="ends_on" name="ends_on" type="date" min={today} required className="input" /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="note">Note (optional)</label>
              <input id="note" name="note" maxLength={500} className="input" placeholder="At ASCB 2026, free on Saturday evening. Coffee?" /></div>
          </div>
        </ActionForm>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Upcoming trips</h2>
        {trips.length === 0 && <p className="text-sm text-stone-500">No trips shared yet.</p>}
        {trips.map((t) => {
          const p = who.get(t.author_id);
          const local = myCity && t.city.trim().toLowerCase() === myCity;
          return (
            <article key={t.id} className={`card flex items-start gap-3 ${local ? "border-sky-300 bg-sky-50" : ""}`}>
              {p && <Link href={`/members/${p.id}`}><Avatar src={p.avatar} name={p.full_name} size={44} /></Link>}
              <div className="min-w-0 flex-1 text-sm">
                <p><b>{p ? <Link href={`/members/${p.id}`} className="hover:text-brand-700">{p.full_name}</Link> : "A member"}</b>
                  {p?.batch_year ? <span className="text-stone-500"> · Batch {p.batch_year}</span> : null}</p>
                <p className="text-base">📍 <b>{t.city}</b>{t.country ? `, ${t.country}` : ""} · {d(t.starts_on)}–{d(t.ends_on)}</p>
                {local && <p className="text-xs font-semibold text-sky-700">That&apos;s your city!</p>}
                {t.note && <p className="mt-1 text-stone-700">{t.note}</p>}
              </div>
              {(t.author_id === user.id || isAdmin) && (
                <form action={deleteTrip}><input type="hidden" name="id" value={t.id} /><ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
                  title="Delete this trip?" message="It will no longer be shown to alumni in that city." confirmLabel="Delete trip">Delete</ConfirmButton></form>
              )}
            </article>
          );
        })}
      </section>
      {!profile?.city && <p className="text-sm text-stone-500">Add your city to <Link href="/profile" className="underline">your profile</Link> to hear when alumni visit.</p>}
    </div>
  );
}
