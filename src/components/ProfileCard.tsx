import Link from "next/link";
import { roleLabel, withTitle } from "@/lib/constants";
import type { Profile } from "@/lib/types";
import { Avatar } from "./Avatar";

export function ProfileCard({ p }: { p: Profile }) {
  const unclaimed = p.status === "unclaimed";
  return (
    <Link href={`/members/${p.id}`} className={`card block transition hover:border-brand-500 ${unclaimed ? "opacity-70" : ""}`}>
      <div className="flex items-start gap-3">
        <Avatar src={p.avatar} name={p.full_name} size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-stone-900">{withTitle(p.full_name, p.title)}</h3>
            {unclaimed && <span className="chip">Not yet joined</span>}
          </div>
      <p className="mt-0.5 text-sm text-stone-600">
        {roleLabel(p.program, p.end_year)}{p.batch_year ? ` · ${p.batch_year}${p.end_year ? `–${p.end_year}` : ""}` : ""}
        {p.pi_name ? ` · ${p.pi_name} lab` : ""}
      </p>
      {(p.current_position || p.current_org) && (
        <p className="mt-2 text-sm text-stone-800">
          {[p.current_position, p.current_org].filter(Boolean).join(", ")}
        </p>
      )}
      {(p.city || p.country) && (
        <p className="text-xs text-stone-500">{[p.city, p.country].filter(Boolean).join(", ")}</p>
      )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {p.can_refer && <span className="chip-brand">Can refer</span>}
        {p.mentor_applications && <span className="chip-brand">Reviews SOPs</span>}
        {p.mentor_relocation.length > 0 && <span className="chip-brand">Relocation: {p.mentor_relocation.join(", ")}</span>}
        {p.keywords.slice(0, 4).map((k) => <span key={k} className="chip">{k}</span>)}
      </div>
    </Link>
  );
}
