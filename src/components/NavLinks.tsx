"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; icon: string; badge?: number };

const isActive = (path: string, href: string) => path === href || path.startsWith(href + "/");

function Badge({ n, className = "" }: { n?: number; className?: string }) {
  if (!n) return null;
  return <span className={`rounded-full bg-amber-500 px-1.5 text-[10px] font-bold leading-4 text-white ${className}`}>{Math.min(n, 99)}</span>;
}

/** Desktop: inline links in the top bar. */
export function TopLinks({ items }: { items: Item[] }) {
  const path = usePathname();
  // Highlight only the most specific match (so /community/polls lights "Polls", not also "Community").
  const best = items.filter((i) => isActive(path, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <div className="hidden gap-5 text-sm font-medium md:flex">
      {items.map((i) => (
        <Link key={i.href} href={i.href}
          className={i.href === best ? "text-brand-700" : "text-stone-600 hover:text-brand-700"}>
          {i.label}<Badge n={i.badge} className="ml-1" />
        </Link>
      ))}
    </div>
  );
}

/** Phones: a fixed tab bar at the bottom, within thumb reach. */
export function BottomTabs({ items }: { items: Item[] }) {
  const path = usePathname();
  const best = items.filter((i) => isActive(path, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="flex">
        {items.map((i) => {
          const on = i.href === best;
          return (
            <li key={i.href} className="flex-1">
              <Link href={i.href} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-brand-700" : "text-stone-500"}`}>
                <span className={`text-xl leading-6 ${on ? "" : "grayscale"}`} aria-hidden>{i.icon}</span>
                {i.label}
                <Badge n={i.badge} className="absolute left-1/2 top-1 ml-2" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
