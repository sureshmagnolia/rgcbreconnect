import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import Link from "next/link";
import { requireVerified } from "@/lib/auth";
import { OPPORTUNITY_TYPES } from "@/lib/constants";
import { closeOpportunity } from "@/app/actions";
import type { Opportunity } from "@/lib/types";

export const metadata = { title: "Opportunities" };

export default async function Opportunities({ searchParams }: { searchParams: Promise<{ type?: string; refer?: string }> }) {
  const sp = await searchParams;
  const { supabase, user, isAdmin } = await requireVerified();

  let q = supabase.from("opportunities").select("*").eq("is_open", true);
  if (sp.type && sp.type in OPPORTUNITY_TYPES) q = q.eq("type", sp.type);
  if (sp.refer) q = q.eq("can_refer", true);
  const { data } = await q.order("created_at", { ascending: false }).limit(100);
  const items = (data ?? []) as Opportunity[];

  // Poster names (profiles are RLS-visible to verified members)
  const authorIds = [...new Set(items.map((o) => o.author_id))];
  const { data: authors } = authorIds.length
    ? await supabase.from("profiles").select("id, user_id, full_name").in("user_id", authorIds)
    : { data: [] };
  const byUser = new Map((authors ?? []).map((a) => [a.user_id, a]));
  const today = new Date().toISOString().slice(0, 10);

  const tab = (type?: string, label?: string) => {
    const active = (sp.type ?? "") === (type ?? "");
    const params = new URLSearchParams({ ...(type ? { type } : {}), ...(sp.refer ? { refer: "1" } : {}) });
    return (
      <Link key={type ?? "all"} href={`/opportunities?${params}`}
        className={`rounded-full px-3 py-1 text-sm ${active ? "bg-brand-600 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200"}`}>
        {label}
      </Link>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Opportunities & referrals</h1>
          <p className="text-sm text-stone-600">PhD and postdoc positions, industry R&D roles, grants and collaborations posted by alumni.</p>
        </div>
        <Link href="/opportunities/new" className="btn">Post an opportunity</Link>
      </div>
      <div className="flex flex-wrap gap-2">
        {tab(undefined, "All")}
        {Object.entries(OPPORTUNITY_TYPES).map(([k, v]) => tab(k, v))}
        <Link href={`/opportunities?${new URLSearchParams({ ...(sp.type ? { type: sp.type } : {}), ...(sp.refer ? {} : { refer: "1" }) })}`}
          className={`rounded-full px-3 py-1 text-sm ${sp.refer ? "bg-amber-500 text-white" : "bg-white text-amber-700 ring-1 ring-amber-200"}`}>
          ★ Referral available
        </Link>
      </div>

      {items.length === 0 ? (
        <p className="card text-stone-500">Nothing posted here yet. Know of an opening? Post it.</p>
      ) : (
        <ul className="space-y-4">
          {items.map((o) => {
            const author = byUser.get(o.author_id);
            const expired = o.deadline && o.deadline < today;
            return (
              <li key={o.id} className="card">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip-brand">{OPPORTUNITY_TYPES[o.type]}</span>
                  {o.can_refer && <span className="chip bg-amber-100 text-amber-800">★ Poster can refer</span>}
                  {o.deadline && (
                    <span className={`chip ${expired ? "bg-red-50 text-red-700" : ""}`}>
                      Deadline {new Date(o.deadline).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-lg font-semibold">{o.title}</h2>
                <p className="text-sm text-stone-600">{[o.organization, o.location, o.country].filter(Boolean).join(" · ")}</p>
                <p className="mt-3 whitespace-pre-line text-sm text-stone-800">{o.description}</p>
                <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                  {o.apply_url && <a href={o.apply_url} target="_blank" rel="noopener noreferrer" className="btn-ghost py-1.5">Details / apply ↗</a>}
                  {author && <Link href={`/members/${author.id}`} className="text-brand-700 hover:underline">Ask {author.full_name}</Link>}
                  <span className="text-stone-400">Posted {new Date(o.created_at).toLocaleDateString("en-IN")}</span>
                  {(o.author_id === user.id || isAdmin) && (
                    <form action={closeOpportunity} className="ml-auto">
                      <input type="hidden" name="id" value={o.id} />
                      <ConfirmButton className="text-stone-500 hover:text-red-600" tone="warning" icon="📪"
                        title="Close this opportunity?" message="It will be marked as filled and taken off the open list." confirmLabel="Close it">Mark filled / close</ConfirmButton>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
