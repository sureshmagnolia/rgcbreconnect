import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { EVENT_KINDS } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import { ActionForm } from "@/components/ActionForm";
import { createEvent, deleteEvent, rsvp } from "@/app/community-actions";

export const metadata = { title: "Events" };

type Ev = { id: string; author_id: string; kind: string; title: string; description: string | null; starts_at: string;
  ends_at: string | null; location: string | null; link: string | null };
type R = { event_id: string; user_id: string; status: string };

const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric",
  hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso)) + " IST";

export default async function Events({ searchParams }: { searchParams: Promise<{ past?: string }> }) {
  const { past } = await searchParams;
  const { supabase, user, isAdmin } = await requireVerified();
  const cutoff = new Date(Date.now() - 3 * 3600e3).toISOString();
  const q = supabase.from("events").select("*").limit(50);
  const { data } = past ? await q.lt("starts_at", cutoff).order("starts_at", { ascending: false }) : await q.gte("starts_at", cutoff).order("starts_at");
  const events = (data ?? []) as Ev[];
  const ids = events.map((e) => e.id);
  const { data: rs } = ids.length ? await supabase.from("event_rsvps").select("event_id, user_id, status").in("event_id", ids) : { data: [] };
  const rsvps = (rs ?? []) as R[];
  const userIds = [...new Set([...rsvps.map((r) => r.user_id), ...events.map((e) => e.author_id)])];
  const { data: ps } = userIds.length ? await supabase.from("profiles").select("id, user_id, full_name, avatar").in("user_id", userIds) : { data: [] };
  const who = new Map((ps ?? []).map((p) => [p.user_id, p]));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">📅 Events</h1>
          <p className="text-stone-600">Science Chai talks, “ask me anything” sessions, reunions and local meetups.</p>
        </div>
        <Link href={past ? "/community/events" : "/community/events?past=1"} className="btn-ghost">{past ? "Upcoming events" : "Past events"}</Link>
      </div>

      {!past && (
        <details className="card">
          <summary className="cursor-pointer font-semibold">➕ Host an event</summary>
          <ActionForm action={createEvent} submit="Create event" className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><label className="label" htmlFor="title">Title</label>
                <input id="title" name="title" required maxLength={150} className="input" placeholder="Science Chai: CRISPR screens in 15 minutes" /></div>
              <div><label className="label" htmlFor="kind">Kind</label>
                <select id="kind" name="kind" className="input" defaultValue="science_chai">
                  {Object.entries(EVENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select></div>
              <div><label className="label" htmlFor="location">Where</label>
                <input id="location" name="location" maxLength={200} className="input" placeholder="Online, or Café Mojo, Bengaluru" /></div>
              <div><label className="label" htmlFor="starts_at">Starts (India time)</label>
                <input id="starts_at" name="starts_at" type="datetime-local" required className="input" /></div>
              <div><label className="label" htmlFor="ends_at">Ends (optional)</label>
                <input id="ends_at" name="ends_at" type="datetime-local" className="input" /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="link">Video call or registration link (optional)</label>
                <input id="link" name="link" type="url" maxLength={300} className="input" placeholder="https://meet.google.com/…" /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="description">Details</label>
                <textarea id="description" name="description" rows={3} maxLength={3000} className="input" /></div>
            </div>
          </ActionForm>
        </details>
      )}

      {events.length === 0 && <p className="card text-center text-stone-500">{past ? "No past events yet." : "Nothing scheduled yet. Host the first Science Chai!"}</p>}
      {events.map((e) => {
        const mine = rsvps.find((r) => r.event_id === e.id && r.user_id === user.id)?.status;
        const going = rsvps.filter((r) => r.event_id === e.id && r.status === "going");
        const maybe = rsvps.filter((r) => r.event_id === e.id && r.status === "maybe").length;
        const host = who.get(e.author_id);
        return (
          <article key={e.id} id={e.id} className="card scroll-mt-20 space-y-3 target:ring-2 target:ring-brand-500">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="chip-brand">{EVENT_KINDS[e.kind] ?? "📅 Event"}</span>
                <h2 className="mt-1 text-lg font-semibold">{e.title}</h2>
                <p className="text-sm text-stone-600">🗓️ {when(e.starts_at)}{e.location ? ` · 📍 ${e.location}` : ""}</p>
                {host && <p className="text-xs text-stone-500">Hosted by <Link href={`/members/${host.id}`} className="hover:text-brand-700">{host.full_name}</Link></p>}
              </div>
              {(e.author_id === user.id || isAdmin) && (
                <form action={deleteEvent}><input type="hidden" name="id" value={e.id} /><ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
                  title="Delete this event?" message="The event and everyone's RSVPs will be removed. This can't be undone." confirmLabel="Delete event">Delete</ConfirmButton></form>
              )}
            </div>
            {e.description && <p className="whitespace-pre-line text-sm text-stone-800">{e.description}</p>}
            {e.link && mine && <a href={e.link} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-700 underline">Join link →</a>}
            {e.link && !mine && !past && <p className="text-xs text-stone-500">RSVP to see the joining link.</p>}
            <div className="flex flex-wrap items-center gap-3">
              {!past && (
                <div className="flex gap-1">
                  {([["going", "✓ Going"], ["maybe", "Maybe"], ...(mine ? [["none", "Can't go"]] : [])] as const).map(([v, label]) => (
                    <form key={v} action={rsvp}>
                      <input type="hidden" name="event_id" value={e.id} />
                      <input type="hidden" name="status" value={v} />
                      <button className={mine === v ? "btn py-1.5" : `btn-ghost py-1.5${v === "none" ? " text-stone-500" : ""}`}>{label}</button>
                    </form>
                  ))}
                </div>
              )}
              <div className="flex -space-x-2">
                {going.slice(0, 8).map((r) => { const p = who.get(r.user_id); return p ? <span key={r.user_id} title={p.full_name} className="rounded-full ring-2 ring-white"><Avatar src={p.avatar} name={p.full_name} size={28} /></span> : null; })}
              </div>
              <span className="text-xs text-stone-500">{going.length} going{maybe ? ` · ${maybe} maybe` : ""}</span>
            </div>
          </article>
        );
      })}
    </div>
  );
}
