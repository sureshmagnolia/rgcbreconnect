import Link from "next/link";
import { ConfirmButton } from "@/components/confirm/ConfirmButton";
import { deleteStint } from "@/app/actions";
import { years, type Step } from "@/lib/journey";

/** "At RGCB": every role someone had, with where they belonged, in the names of their own years. */
export function Journey({ steps, editable }: { steps: Step[]; editable?: boolean }) {
  return (
    <ol className="relative space-y-3 border-l-2 border-brand-100 pl-5">
      {steps.map((s) => (
        <li key={s.key} className="relative">
          <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-600" aria-hidden />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <b>{s.role}</b>
            {years(s) && <span className="text-sm text-stone-500">{years(s)}</span>}
            {editable && s.stintId && (
              <form action={deleteStint} className="ml-auto">
                <input type="hidden" name="id" value={s.stintId} />
                <ConfirmButton className="text-xs text-stone-400 hover:text-red-600" tone="danger" icon="🗑️"
                  title="Remove this role?" message={`“${s.role}${years(s) ? `, ${years(s)}` : ""}” will be removed from your profile.`}
                  confirmLabel="Remove">Remove</ConfirmButton>
              </form>
            )}
          </div>
          {s.home && (
            <p className="text-sm text-stone-600">
              {s.unitId ? <Link href={`/units/${s.unitId}`} className="hover:text-brand-700">{s.home}</Link>
                : s.labId ? <Link href={`/labs/${s.labId}`} className="hover:text-brand-700">{s.home}</Link>
                : s.home}
              {s.now && <span className="text-stone-400"> (now {s.now})</span>}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
