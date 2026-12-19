import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";

const FEATURES = [
  ["Everyone who was part of RGCB", "Students, scientists, research and technical staff, administration and support teams: find people by lab, department, role and year."],
  ["Opportunities & referrals", "PhD, postdoc and industry R&D openings, marked when the poster can refer you internally."],
  ["Mentorship & relocation desk", "See who will read a fellowship SOP or tell you what moving to Germany, the US or Bengaluru is really like."],
  ["Private by default", "Every member is vouched for by three alumni or a moderator. Emails stay hidden; people reach you through a message relay."],
];

export default async function Home({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const { supabase, isVerified } = await getViewer();
  if (isVerified && !deleted) redirect("/home"); // members land on their personal home
  const { data } = await supabase.rpc("community_stats");
  const stats = data?.[0] as { members: number; countries: number; open_opportunities: number } | undefined;

  return (
    <div className="space-y-14">
      {deleted && <p className="card bg-brand-50 text-sm">Your account and all its data have been deleted.</p>}
      <section className="grid gap-8 md:grid-cols-[1.4fr_1fr] md:items-center">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
          <img src="/logo.svg" alt="RGCB ReConnect" width={150} height={167} className="mb-4" />
          <p className="chip-brand mb-4">Independent alumni initiative</p>
          <h1 className="text-4xl font-bold tracking-tight text-stone-900 md:text-5xl">
            Your RGCB lab family, <span className="text-brand-600">wherever the science took you.</span>
          </h1>
          <p className="mt-4 max-w-xl text-lg text-stone-600">
            A research-first network for PhD scholars, MSc graduates, postdocs, project staff and former
            scientists of the Rajiv Gandhi Centre for Biotechnology, Thiruvananthapuram.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/login" className="btn px-5 py-2.5">Apply to join</Link>
            <Link href="/directory" className="btn-ghost px-5 py-2.5">Open the directory</Link>
          </div>
        </div>
        <div className="card grid grid-cols-3 gap-4 text-center">
          {[
            ["Verified members", stats?.members ?? 0],
            ["Countries", stats?.countries ?? 0],
            ["Open positions", stats?.open_opportunities ?? 0],
          ].map(([label, n]) => (
            <div key={label as string}>
              <div className="text-3xl font-bold text-brand-700">{n}</div>
              <div className="mt-1 text-xs text-stone-500">{label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        {FEATURES.map(([t, d]) => (
          <div key={t} className="card">
            <h3 className="font-semibold text-stone-900">{t}</h3>
            <p className="mt-1 text-sm text-stone-600">{d}</p>
          </div>
        ))}
      </section>

      <section className="card bg-brand-50">
        <h2 className="font-semibold text-brand-900">How joining works</h2>
        <ol className="mt-3 grid gap-3 text-sm text-stone-700 sm:grid-cols-3">
          <li><b>1. Sign in with Google.</b> That&apos;s your verified email.</li>
          <li><b>2. Tell us about your time at RGCB:</b> what you did, where you worked, your years, and who can vouch for you.</li>
          <li><b>3. Three members endorse you</b>, or a moderator approves. Then everything opens up.</li>
        </ol>
      </section>
    </div>
  );
}
