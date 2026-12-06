import Link from "next/link";
import { requireVerified } from "@/lib/auth";

export const metadata = { title: "Batches" };

export default async function Batches() {
  const { supabase, profile } = await requireVerified();
  const { data } = await supabase.rpc("batch_leaderboard");
  const rows = (data ?? []) as { batch_year: number; members: number }[];
  const max = Math.max(1, ...rows.map((r) => r.members));
  const byYear = [...rows].sort((a, b) => b.batch_year - a.batch_year);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">🏆 Batches</h1>
        <p className="text-stone-600">Which batch has brought the most people back? Every batch has its own page. Invite your batchmates to climb the race!</p>
      </div>
      <section className="card">
        <h2 className="mb-3 font-semibold">Batch race</h2>
        {rows.length === 0 ? <p className="text-sm text-stone-500">No batches yet.</p> : (
          <ol className="space-y-2">
            {rows.slice(0, 10).map((r, i) => (
              <li key={r.batch_year}>
                <Link href={`/community/batches/${r.batch_year}`} className="block text-sm hover:text-brand-700">
                  <div className="flex justify-between">
                    <span className={r.batch_year === profile?.batch_year ? "font-bold" : ""}>{["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} Batch of {r.batch_year}{r.batch_year === profile?.batch_year ? " (yours)" : ""}</span>
                    <span>{r.members}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full bg-brand-500" style={{ width: `${(r.members / max) * 100}%` }} /></div>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section>
        <h2 className="mb-2 font-semibold">All batches</h2>
        <ul className="flex flex-wrap gap-2">
          {byYear.map((r) => (
            <li key={r.batch_year}>
              <Link href={`/community/batches/${r.batch_year}`} className={`chip py-1.5 text-sm hover:bg-brand-50 ${r.batch_year === profile?.batch_year ? "ring-2 ring-brand-500" : ""}`}>
                {r.batch_year} · {r.members}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
