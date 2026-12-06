/** Shown instantly on every navigation while the next page loads, so taps never feel ignored. */
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 rounded-md bg-stone-200" />
      <div className="h-4 w-72 max-w-full rounded bg-stone-200" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="card flex items-center gap-3">
          <div className="h-10 w-10 shrink-0 rounded-full bg-stone-200" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 rounded bg-stone-200" />
            <div className="h-3 w-2/3 rounded bg-stone-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
