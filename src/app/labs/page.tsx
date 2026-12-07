import Link from "next/link";
import { requireVerified } from "@/lib/auth";

export const metadata = { title: "Lab families" };

type Lab = { id: string; full_name: string; designation: string | null; division: string | null; is_current: boolean;
  head_profile: string | null; members: number; first_batch: number | null; last_batch: number | null };

const norm = (s: string) => s.toLowerCase().replace(/^\s*((professor|prof|dr)\.?\s+)+/, "").replace(/[^a-z0-9]+/g, " ").trim();

export default async function LabsPage({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireVerified();
  const { data } = await supabase.rpc("lab_families");
  let labs = (data ?? []) as Lab[];
  const q = norm(sp.q?.slice(0, 80) ?? "");
  if (q) labs = labs.filter((l) => q.split(" ").every((w) => norm(`${l.full_name} ${l.division ?? ""}`).includes(w)));
  if (sp.show === "current") labs = labs.filter((l) => l.is_current);
  if (sp.show === "former") labs = labs.filter((l) => !l.is_current);
  const total = labs.reduce((n, l) => n + l.members, 0);
  // Contextual: list labs that have members on ReConnect; all scientists only when searching or asked.
  const everyone = !!q || sp.show === "all";
  const hidden = everyone ? 0 : labs.filter((l) => l.members === 0).length;
  if (!everyone) labs = labs.filter((l) => l.members > 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">🌳 Lab families</h1>
        <p className="text-stone-600">Every RGCB scientist and the students who trained with them. Find your academic siblings.</p>
      </div>
      {profile?.scientist_id && (
        <Link href={`/labs/${profile.scientist_id}`} className="card flex items-center gap-3 bg-brand-50 hover:bg-brand-100">
          <span className="text-2xl">🏡</span><span className="flex-1"><b>Your lab family:</b> {profile.pi_name}</span><span className="text-brand-700">→</span>
        </Link>
      )}
      {profile && !profile.scientist_id && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          Pick your PI from the list on <Link href="/profile" className="underline">your profile</Link> to join your lab family.
        </p>
      )}
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={sp.q} className="input max-w-xs" placeholder="Search a scientist or division" />
        <select name="show" defaultValue={sp.show ?? ""} className="input max-w-40">
          <option value="">Labs with members</option><option value="all">All scientists</option><option value="current">Current scientists</option><option value="former">Former scientists</option>
        </select>
        <button className="btn">Search</button>
      </form>
      <p className="text-sm text-stone-500">
        {labs.length} labs · {total} members placed in a lab family
        {hidden > 0 && <> · <Link href="/labs?show=all" className="underline">show {hidden} more scientists</Link> whose labmates haven&apos;t joined yet</>}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {labs.map((l) => (
          <li key={l.id}>
            <Link href={`/labs/${l.id}`} className="card block h-full hover:border-brand-500">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{l.full_name}{l.head_profile && <span className="ml-1 text-brand-700" title="On ReConnect">✓</span>}</h2>
                <span className={`chip shrink-0 ${l.is_current ? "bg-brand-50 text-brand-700" : ""}`}>{l.is_current ? "Current" : "Former"}</span>
              </div>
              {l.division && <p className="text-xs text-stone-500">{l.division}</p>}
              <p className="mt-2 text-sm">
                {l.members > 0
                  && <><b>{l.members}</b> {l.members === 1 ? "member" : "members"}{l.first_batch ? ` · batches ${l.first_batch}${l.last_batch !== l.first_batch ? `–${l.last_batch}` : ""}` : ""}</>}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
