import Link from "next/link";
import { requireVerified } from "@/lib/auth";

export const metadata = { title: "Community" };

export default async function Community() {
  const { supabase, profile } = await requireVerified();
  const today = new Date().toISOString().slice(0, 10);
  const [{ count: events }, { count: trips }, { data: coffee }, { data: quizzes }, { count: polls }, { count: spotlights }] = await Promise.all([
    supabase.from("events").select("id", { count: "exact", head: true }).gte("starts_at", new Date().toISOString()),
    supabase.from("trips").select("id", { count: "exact", head: true }).gte("ends_on", today),
    supabase.rpc("coffee_count"),
    supabase.rpc("list_quizzes", { max: 5 }),
    supabase.from("polls").select("id", { count: "exact", head: true }).gt("closes_at", new Date(Date.now() - 14 * 864e5).toISOString()),
    supabase.from("spotlights").select("id", { count: "exact", head: true }),
  ]);
  const quizList = (quizzes ?? []) as { closed: boolean }[];
  const openQuiz = quizList.some((q) => !q.closed);
  const tiles = [
    ...(polls ? [{ href: "/community/polls", icon: "🗳️", title: "Polls", text: "Have your say: vote openly or secretly." }] : []),
    { href: "/labs", icon: "🌳", title: "Lab families", text: "Every RGCB scientist and the students who trained with them. Find your academic siblings." },
    { href: "/units", icon: "🏛️", title: "Departments & facilities", text: "The technical, administrative and support teams, under every name they've had. Find colleagues from your years." },
    { href: "/community/batches", icon: "🏆", title: "Batches & batch race", text: "One page per batch, and which batch has brought the most people back." },
    { href: "/community/events", icon: "📅", title: "Events", text: events ? `${events} coming up: Science Chai, AMAs, reunions and meetups.` : "Science Chai talks, AMAs, reunions and meetups. Host one!" },
    ...(quizList.length ? [{ href: "/community/quiz", icon: "🧠", title: "Weekly quiz", text: openQuiz ? "A quiz is open now. Answer in 10 seconds!" : "Science and RGCB trivia, and “guess the image”." }] : []),
    { href: "/community/town", icon: "✈️", title: "I’m in town", text: trips ? `${trips} upcoming trips. Visiting a city? Alumni there get a heads-up.` : "Visiting a city? Alumni who live there get a heads-up." },
    { href: "/profile#coffee", icon: "☕", title: "Coffee roulette", text: (coffee as number) > 1 ? `${coffee} members are paired for a 20-minute chat each month. Opt in on your profile.` : "Get paired with an alumnus for a 20-minute chat each month. Opt in on your profile." },
    ...(spotlights ? [{ href: "/community/spotlight", icon: "🌟", title: "Alumnus of the month", text: "Stories from RGCB alumni around the world." }] : []),
    { href: "/home#composer", icon: "🎉", title: "Shout-outs & bio-art", text: "Share a new job, paper or defence, a throwback, a lab fail or your best microscopy art (🎨 Bio-art tag)." },
  ];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">🎪 Community</h1>
        <p className="text-stone-600">Ways to reconnect with your RGCB family{profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}.</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => (
          <li key={t.href}>
            <Link href={t.href} className="card flex h-full gap-3 hover:border-brand-500">
              <span className="text-3xl" aria-hidden>{t.icon}</span>
              <span><b className="block">{t.title}</b><span className="text-sm text-stone-600">{t.text}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
