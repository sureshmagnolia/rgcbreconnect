import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { PROGRAMS } from "@/lib/constants";
import type { Profile } from "@/lib/types";
import { ContactForm } from "./ContactForm";
import { Avatar } from "@/components/Avatar";

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile: me } = await requireVerified();
  const { data: p } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle<Profile>();
  if (!p) notFound();

  const [{ data: email }, { data: labmates }] = await Promise.all([
    supabase.rpc("visible_email", { pid: p.id }),
    p.pi_name
      ? supabase.from("profiles").select("id, full_name, program, batch_year, status")
          .eq("pi_name", p.pi_name).neq("id", p.id).order("batch_year").limit(24)
      : Promise.resolve({ data: [] }),
  ]);
  const lab = (labmates ?? []) as Pick<Profile, "id" | "full_name" | "program" | "batch_year" | "status">[];
  const isMe = me?.id === p.id;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <article className="card space-y-5">
        <header className="flex gap-5">
          <Avatar src={p.avatar} name={p.full_name} size={96} />
          <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{p.full_name}</h1>
            {p.status === "unclaimed" && <span className="chip">Roster record · not yet joined</span>}
          </div>
          <p className="text-stone-600">
            {PROGRAMS[p.program]}{p.batch_year ? ` · ${p.batch_year}${p.end_year ? `–${p.end_year}` : ""}` : ""}
            {p.division ? ` · ${p.division}` : ""}
          </p>
          {(p.current_position || p.current_org) && (
            <p className="mt-2 font-medium">{[p.current_position, p.current_org].filter(Boolean).join(", ")}</p>
          )}
          {(p.city || p.country) && <p className="text-sm text-stone-500">{[p.city, p.country].filter(Boolean).join(", ")}</p>}
          </div>
        </header>

        <div className="flex flex-wrap gap-1.5">
          {p.can_refer && <span className="chip-brand">Can give internal referrals</span>}
          {p.mentor_applications && <span className="chip-brand">Open to reviewing SOPs / fellowship applications</span>}
          {p.mentor_relocation.length > 0 && <span className="chip-brand">Can advise on moving to {p.mentor_relocation.join(", ")}</span>}
        </div>

        {p.pi_name && <p><span className="text-sm text-stone-500">PI / Lab at RGCB:</span> {p.pi_name}</p>}
        {p.thesis_title && <p><span className="text-sm text-stone-500">Thesis:</span> <i>{p.thesis_title}</i></p>}
        {p.bio && <p className="whitespace-pre-line text-stone-800">{p.bio}</p>}
        {p.keywords.length > 0 && (
          <div className="flex flex-wrap gap-1.5">{p.keywords.map((k) => <span key={k} className="chip">{k}</span>)}</div>
        )}

        <div className="flex flex-wrap gap-4 text-sm">
          {p.orcid && <a className="text-brand-700 underline" href={`https://orcid.org/${p.orcid}`} target="_blank" rel="noopener noreferrer">ORCID {p.orcid}</a>}
          {p.linkedin_url && <a className="text-brand-700 underline" href={p.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
          {p.website_url && <a className="text-brand-700 underline" href={p.website_url} target="_blank" rel="noopener noreferrer">Website</a>}
          {email && <a className="text-brand-700 underline" href={`mailto:${email}`}>{email as string}</a>}
        </div>
        {isMe && <Link href="/profile" className="btn-ghost">Edit my profile</Link>}
      </article>

      <aside className="space-y-6">
        {!isMe && p.status === "verified" && <ContactForm toProfile={p.id} name={p.full_name} />}
        {lab.length > 0 && (
          <div className="card">
            <h2 className="font-semibold">Lab lineage: {p.pi_name}</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {lab.map((m) => (
                <li key={m.id}>
                  <Link href={`/members/${m.id}`} className="hover:text-brand-700">
                    {m.full_name}
                  </Link>{" "}
                  <span className="text-stone-500">· {PROGRAMS[m.program]}{m.batch_year ? ` ${m.batch_year}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}
