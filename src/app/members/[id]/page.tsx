import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVerified } from "@/lib/auth";
import { BADGES, PROGRAMS, whatsappLink } from "@/lib/constants";
import type { Profile } from "@/lib/types";
import { ContactForm } from "./ContactForm";
import { Avatar } from "@/components/Avatar";
import { Composer } from "@/components/feed/Composer";
import { PostCard } from "@/components/feed/PostCard";
import { loadFeed } from "@/lib/feed";
import { todayIST } from "@/lib/constants";

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, profile: me, isAdmin } = await requireVerified();
  const { data: p } = await supabase.from("profiles").select("*").eq("id", id).maybeSingle<Profile>();
  if (!p) notFound();

  const [wall, { data: bdays }] = await Promise.all([
    loadFeed(supabase, user.id, { aboutProfile: id, limit: 20 }),
    supabase.rpc("upcoming_birthdays", { today: todayIST(), days: 0 }),
  ]);
  const birthdayToday = ((bdays ?? []) as { profile_id: string }[]).some((b) => b.profile_id === id);
  const [{ data: email }, { data: phones }, { data: badges }, { data: labmates }, { data: headsLab }] = await Promise.all([
    supabase.rpc("visible_email", { pid: p.id }),
    supabase.rpc("visible_phones", { pid: p.id }),
    supabase.rpc("member_badges", { pid: p.id }),
    p.scientist_id || p.pi_name
      ? (p.scientist_id
          ? supabase.from("profiles").select("id, full_name, program, batch_year, status").eq("scientist_id", p.scientist_id)
          : supabase.from("profiles").select("id, full_name, program, batch_year, status").eq("pi_name", p.pi_name!))
          .eq("status", "verified").neq("id", p.id).order("batch_year").limit(24)
      : Promise.resolve({ data: [] }),
    supabase.from("scientists").select("id, full_name").eq("profile_id", p.id).maybeSingle(),
  ]);
  const phone = ((phones ?? []) as { phone: string | null; whatsapp: string | null }[])[0];
  const lab = (labmates ?? []) as Pick<Profile, "id" | "full_name" | "program" | "batch_year" | "status">[];
  const isMe = me?.id === p.id;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <article className="card space-y-5">
        <header className="flex flex-col gap-4 sm:flex-row sm:gap-5">
          <Avatar src={p.avatar} name={p.full_name} size={96} />
          <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{p.full_name}</h1>
            {p.status === "unclaimed" && <span className="chip">Roster record · not yet joined</span>}
            {birthdayToday && <span className="chip bg-pink-100 text-pink-700">🎂 Birthday today!</span>}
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

        {((badges ?? []) as string[]).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {((badges ?? []) as string[]).map((b) => BADGES[b] && (
              <span key={b} className="chip bg-amber-50 text-amber-800 ring-1 ring-amber-200" title={BADGES[b].how}>{BADGES[b].icon} {BADGES[b].label}</span>
            ))}
          </div>
        )}

        {headsLab && (
          <p><span className="text-sm text-stone-500">Guide / PI at RGCB:</span>{" "}
            <Link href={`/labs/${headsLab.id}`} className="text-brand-700 hover:underline">heads the {headsLab.full_name} lab →</Link></p>
        )}
        {p.pi_name && p.scientist_id !== headsLab?.id && (
          <p><span className="text-sm text-stone-500">{headsLab ? "Trained at RGCB with:" : "PI / Lab at RGCB:"}</span>{" "}
            {p.scientist_id ? <Link href={`/labs/${p.scientist_id}`} className="text-brand-700 hover:underline">{p.pi_name} lab family →</Link> : p.pi_name}</p>
        )}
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
          {phone?.phone && <a className="text-brand-700 underline" href={`tel:${phone.phone.replace(/[^+0-9]/g, "")}`}>📞 {phone.phone}</a>}
          {phone?.whatsapp && <a className="text-brand-700 underline" href={whatsappLink(phone.whatsapp)} target="_blank" rel="noopener noreferrer">💬 WhatsApp</a>}
        </div>
        {isMe && <Link href="/profile" className="btn-ghost">Edit my profile</Link>}
      </article>

      <section className="space-y-4 lg:col-start-1">
        <h2 className="text-lg font-semibold">{isMe ? "Your wall" : `${p.full_name.split(" ")[0]}'s wall`} <span className="text-sm font-normal text-stone-500">· wishes & shout-outs</span></h2>
        {!isMe && p.status === "verified" && (
          <Composer about={{ id: p.id, name: p.full_name }} kind={birthdayToday ? "wish" : "general"} showTags={false}
            placeholder={birthdayToday ? `Happy birthday, ${p.full_name.split(" ")[0]}! 🎂` : `Congratulate or say hi to ${p.full_name.split(" ")[0]}…`} />
        )}
        {wall.length === 0
          ? <p className="text-sm text-stone-500">{isMe ? "Wishes and shout-outs from others will appear here." : "Nothing here yet. Be the first to write something!"}</p>
          : wall.map((post) => <PostCard key={post.id} post={post} me={user.id} isAdmin={isAdmin} />)}
      </section>

      <aside className="space-y-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {!isMe && p.status === "verified" && <ContactForm toProfile={p.id} name={p.full_name} />}
        {lab.length > 0 && (
          <div className="card">
            <h2 className="font-semibold">
              {p.scientist_id ? <Link href={`/labs/${p.scientist_id}`} className="hover:text-brand-700">Lab family: {p.pi_name} →</Link> : `Lab lineage: ${p.pi_name}`}
            </h2>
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
