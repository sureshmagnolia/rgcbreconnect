import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { roleLabel } from "@/lib/constants";
import { Avatar } from "@/components/Avatar";
import type { Profile } from "@/lib/types";

type M = Pick<Profile, "id" | "full_name" | "avatar" | "program" | "pi_name" | "current_position" | "current_org" | "city" | "country">;

export default async function Batch({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  const y = Number(year);
  if (!/^\d{4}$/.test(year) || y < 1990 || y > 2100) notFound();
  const { supabase, profile } = await requireVerified();
  const { data } = await supabase.from("profiles")
    .select("id, full_name, avatar, program, pi_name, current_position, current_org, city, country")
    .eq("status", "verified").eq("batch_year", y).order("full_name").limit(300);
  const people = (data ?? []) as M[];
  const places = new Map<string, number>();
  for (const p of people) if (p.country) places.set(p.country, (places.get(p.country) ?? 0) + 1);
  const now = new Date().getFullYear();

  return (
    <div className="space-y-6">
      <Link href="/community/batches" className="text-sm text-stone-500 hover:text-brand-700">← All batches</Link>
      <header className="card text-center">
        <p className="text-4xl">🎓</p>
        <h1 className="text-2xl font-bold">Batch of {y}</h1>
        <p className="text-stone-600">{people.length} on ReConnect{now - y > 0 ? ` · ${now - y} years since you all arrived at RGCB` : ""}</p>
        {places.size > 0 && (
          <p className="mt-2 text-sm">🌍 Where are we now? {[...places.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} (${n})`).join(" · ")}</p>
        )}
        {profile?.batch_year === y && <p className="mt-2 chip-brand">This is your batch</p>}
      </header>
      {people.length === 0 ? <p className="text-center text-stone-500">No one from this batch has joined yet.</p> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {people.map((p) => (
            <li key={p.id}>
              <Link href={`/members/${p.id}`} className="card flex h-full flex-col items-center p-4 text-center hover:border-brand-500">
                <Avatar src={p.avatar} name={p.full_name} size={72} />
                <b className="mt-2 text-sm">{p.full_name}</b>
                <span className="text-xs text-stone-500">{roleLabel(p.program)}{p.pi_name ? ` · ${p.pi_name}` : ""}</span>
                {(p.current_org || p.city) && <span className="mt-1 text-xs text-stone-600">Now: {[p.current_org, p.city ?? p.country].filter(Boolean).join(", ")}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
