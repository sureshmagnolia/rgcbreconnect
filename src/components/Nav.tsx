import Link from "next/link";
import { getViewer } from "@/lib/auth";
import { Avatar } from "./Avatar";
import { BottomTabs, TopLinks } from "./NavLinks";

export async function Nav() {
  const { supabase, user, profile, isVerified, isAdmin } = await getViewer();
  const [{ data: waiting }, { count: unread }] = await Promise.all([
    isVerified ? supabase.rpc("pending_application_count") : Promise.resolve({ data: 0 }),
    user ? supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null)
         : Promise.resolve({ count: 0 }),
  ]);
  const apps = (waiting as number) || 0;
  const top = [
    { href: "/home", label: "Home", icon: "🏠" },
    { href: "/directory", label: "Directory", icon: "👥" },
    { href: "/opportunities", label: "Opportunities", icon: "💼" },
    { href: "/applications", label: "Applications", icon: "🤝", badge: apps },
    ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: "🛡️" }] : []),
  ];
  const tabs = [
    { href: "/home", label: "Home", icon: "🏠" },
    { href: "/directory", label: "People", icon: "👥" },
    { href: "/opportunities", label: "Openings", icon: "💼" },
    { href: "/applications", label: "Approve", icon: "🤝", badge: apps },
    { href: "/profile", label: "Me", icon: "🙂" },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
        <nav className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-2.5">
          <Link href={isVerified ? "/home" : "/"} className="shrink-0 text-lg font-bold tracking-tight text-brand-700">
            RGCB&nbsp;<span className="text-stone-800">ReConnect</span>
          </Link>
          {isVerified && <TopLinks items={top} />}
          <div className="ml-auto flex items-center gap-3 text-sm">
            {user ? (
              <>
                {isAdmin && <Link href="/admin" className="font-medium text-stone-600 md:hidden" aria-label="Admin">🛡️</Link>}
                <Link href="/notifications" className="relative p-1 text-lg" aria-label="Notifications">
                  🔔
                  {(unread ?? 0) > 0 && (
                    <span className="absolute -right-1 top-0 rounded-full bg-pink-600 px-1.5 text-[10px] font-bold text-white">{Math.min(unread ?? 0, 99)}</span>
                  )}
                </Link>
                {isVerified && (
                  <Link href="/profile" className="hidden items-center gap-2 rounded-full py-1 pl-1 pr-3 hover:bg-stone-100 md:flex">
                    <Avatar src={profile?.avatar} name={profile?.full_name ?? "Me"} size={28} />
                    <span className="font-medium text-stone-700">My profile</span>
                  </Link>
                )}
                <form action="/auth/signout" method="post" className={isVerified ? "hidden md:block" : ""}>
                  <button className="text-stone-500 hover:text-stone-800">Sign out</button>
                </form>
              </>
            ) : (
              <Link href="/login" className="btn py-1.5">Sign in</Link>
            )}
          </div>
        </nav>
      </header>
      {isVerified && <BottomTabs items={tabs} />}
    </>
  );
}
