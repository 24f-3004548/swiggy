/** Placeholder matching the home footprint while saved preferences load. */
export function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your campus" className="motion-safe:animate-pulse">
      <div className="h-4 w-40 rounded bg-surface" />
      <div className="mt-3 h-9 w-72 max-w-full rounded-lg bg-surface" />
      <div className="mt-3 h-4 w-64 max-w-full rounded bg-surface" />
      <div className="mt-12 grid gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="aspect-[16/10] rounded-2xl bg-surface sm:aspect-[2/1]" />
        <div className="h-56 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
