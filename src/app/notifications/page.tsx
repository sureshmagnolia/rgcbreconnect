import Link from "next/link";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { timeAgo } from "@/lib/feed";
import { Avatar } from "@/components/Avatar";
import { MarkRead } from "./MarkRead";

export const metadata = { title: "Notifications" };

type N = { id: string; kind: string; actor_id: string | null; post_id: string | null; detail: string | null; read_at: string | null; created_at: string };

export default async function Notifications() {
  const { supabase, user, isVerified } = await getViewer();
  if (!user) redirect("/login");
  const { data } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(60);
  const items = (data ?? []) as N[];
  const actorIds = [...new Set(items.map((n) => n.actor_id).filter(Boolean))] as string[];
  // Applicants can't read profiles yet, so their actor names just show as "A member".
  const { data: actors } = isVerified && actorIds.length
    ? await supabase.from("profiles").select("id, user_id, full_name, avatar").in("user_id", actorIds)
    : { data: [] };
  const who = new Map((actors ?? []).map((a) => [a.user_id, a]));

  const text = (n: N, name: string) => ({
    reaction: <>{name} reacted {n.detail} to your post</>,
    comment: <>{name} commented: “{n.detail}”</>,
    wish: <>{name} sent you birthday wishes 🎂: “{n.detail}”</>,
    mention: <>{name} posted about you: “{n.detail}”</>,
    endorsed: <>{name} vouched for your application 🤝</>,
    welcome: <>Welcome to RGCB ReConnect! You&apos;re now a verified member. 🎉 {n.detail ? `(${n.detail})` : ""}</>,
    birthday: <>Happy birthday from your whole RGCB family! 🎂🎉</>,
    in_town: <>✈️ {name} is visiting your city: {n.detail}. Meet up?</>,
    coffee: <>☕ Your coffee match this month is {name}. Say hello and fix a 20-minute chat!</>,
    event: <>📅 {name} is going to your event “{n.detail}”</>,
    paper: <>📄 New paper on your ORCID: “{n.detail}”. Share it as a shout-out?</>,
    spotlight: <>🌟 You&apos;re featured as alumnus of the month: “{n.detail}”</>,
    poll: <>🗳️ New poll: “{n.detail}”. Have your say!</>,
    lab_family: <>🌳 {n.detail} from your lab family just joined ReConnect. Say welcome!</>,
  } as Record<string, React.ReactNode>)[n.kind] ?? n.kind;

  return (
    <div className="mx-auto max-w-2xl">
      <MarkRead />
      <h1 className="mb-4 text-2xl font-bold">Notifications</h1>
      {items.length === 0 ? <p className="card text-stone-500">Nothing yet. When people react, comment or send you wishes, you&apos;ll see it here.</p> : (
        <ul className="card divide-y divide-stone-100 p-0">
          {items.map((n) => {
            const a = n.actor_id ? who.get(n.actor_id) : null;
            const name = a?.full_name ?? (n.actor_id ? "A member" : "RGCB ReConnect");
            const href = n.post_id ? `/posts/${n.post_id}`
              : ({ welcome: "/home", endorsed: "/pending", in_town: "/community/town", event: "/community/events", spotlight: "/community/spotlight", poll: "/community/polls",
                   paper: "/home#composer", birthday: "/home" } as Record<string, string>)[n.kind]
              ?? (a && (n.kind === "coffee" || n.kind === "lab_family") ? `/members/${a.id}` : "#");
            return (
              <li key={n.id}>
                <Link href={href} className={`flex items-start gap-3 px-4 py-3 text-sm hover:bg-stone-50 ${n.read_at ? "" : "bg-brand-50/60"}`}>
                  {a ? <Avatar src={a.avatar} name={a.full_name} size={36} /> : <span className="text-2xl">{n.kind === "birthday" ? "🎂" : "🧬"}</span>}
                  <span className="flex-1">{text(n, name)}<span className="block text-xs text-stone-400">{timeAgo(n.created_at)}</span></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
