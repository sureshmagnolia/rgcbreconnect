import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { Avatar } from "@/components/Avatar";
import { ActionForm } from "@/components/ActionForm";
import { adminCreateSpotlight, adminDeleteSpotlight } from "@/app/community-actions";

export const metadata = { title: "Alumnus of the month" };

type Person = { id: string; full_name: string; avatar: string | null; batch_year: number | null; current_position: string | null; current_org: string | null };
type S = { id: string; title: string; body: string; created_at: string; profiles: Person | Person[] | null };

export default async function Spotlight({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const { supabase, isAdmin } = await requireVerified();
  const [{ data }, { data: found }] = await Promise.all([
    supabase.from("spotlights").select("id, title, body, created_at, profiles(id, full_name, avatar, batch_year, current_position, current_org)")
      .order("created_at", { ascending: false }).limit(24),
    isAdmin && q
      ? supabase.from("profiles").select("id, full_name, batch_year").eq("status", "verified").ilike("full_name", `%${q.replace(/[%_\\]/g, "").slice(0, 60)}%`).limit(10)
      : Promise.resolve({ data: [] }),
  ]);
  const items = (data ?? []) as S[];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">🌟 Alumnus of the month</h1>
        <p className="text-stone-600">Stories from the RGCB family: where life took them, and what they remember.</p>
      </div>
      {items.length === 0 && <p className="card text-center text-stone-500">The first story is coming soon.</p>}
      {items.map((s, i) => {
        const p = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
        return (
          <article key={s.id} className={`card space-y-3 ${i === 0 ? "bg-gradient-to-br from-amber-50 to-white" : ""}`}>
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              {new Date(s.created_at).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
            </p>
            {p && (
              <Link href={`/members/${p.id}`} className="flex items-center gap-3">
                <Avatar src={p.avatar} name={p.full_name} size={56} />
                <span><b className="text-lg">{p.full_name}</b>
                  <span className="block text-sm text-stone-600">{[p.current_position, p.current_org].filter(Boolean).join(", ")}{p.batch_year ? ` · Batch ${p.batch_year}` : ""}</span></span>
              </Link>
            )}
            <h2 className="text-xl font-bold">{s.title}</h2>
            <p className="whitespace-pre-line text-stone-800">{s.body}</p>
            {isAdmin && <form action={adminDeleteSpotlight}><input type="hidden" name="id" value={s.id} /><ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
              title="Delete this spotlight story?" message="The story will be removed from Alumnus of the month. This can't be undone." confirmLabel="Delete story">Delete</ConfirmButton></form>}
          </article>
        );
      })}

      {isAdmin && (
        <section className="card space-y-3">
          <h2 className="font-semibold">➕ Feature someone (admins)</h2>
          <form className="flex gap-2">
            <input name="q" defaultValue={q} className="input" placeholder="Search members by name" />
            <button className="btn-ghost">Find</button>
          </form>
          {q && (
            <ActionForm action={adminCreateSpotlight} submit="Publish story">
              <select name="profile_id" required className="input">
                <option value="">Choose a member…</option>
                {(found ?? []).map((m) => <option key={m.id} value={m.id}>{m.full_name}{m.batch_year ? ` (${m.batch_year})` : ""}</option>)}
              </select>
              <input name="title" required maxLength={150} className="input" placeholder="Headline, e.g. From the RGCB cell culture room to a lab of her own in Boston" />
              <textarea name="body" required rows={8} maxLength={6000} className="input" placeholder="The interview or story…" />
            </ActionForm>
          )}
        </section>
      )}
    </div>
  );
}
