import Link from "next/link";
import { getViewer } from "@/lib/auth";

export async function Nav() {
  const { user, isVerified, isAdmin } = await getViewer();
  return (
    <header className="border-b border-stone-200 bg-white">
      <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="text-lg font-bold tracking-tight text-brand-700">
          RGCB&nbsp;<span className="text-stone-800">ReConnect</span>
        </Link>
        {isVerified && (
          <div className="flex gap-4 text-sm font-medium text-stone-600">
            <Link href="/directory" className="hover:text-brand-700">Directory</Link>
            <Link href="/opportunities" className="hover:text-brand-700">Opportunities</Link>
            {isAdmin && <Link href="/admin" className="hover:text-brand-700">Moderation</Link>}
          </div>
        )}
        <div className="ml-auto flex items-center gap-3 text-sm">
          {user ? (
            <>
              {isVerified && <Link href="/profile" className="btn-ghost py-1.5">My profile</Link>}
              <form action="/auth/signout" method="post">
                <button className="text-stone-500 hover:text-stone-800">Sign out</button>
              </form>
            </>
          ) : (
            <Link href="/login" className="btn py-1.5">Sign in</Link>
          )}
        </div>
      </nav>
    </header>
  );
}
