import { BrowseSkeleton } from "./home-rails";

/** Placeholder matching the Home context line, headline and first rails while saved preferences load. */
export function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your campus" className="motion-safe:animate-pulse">
      <div className="flex h-11 items-center">
        <div className="h-4 w-56 rounded bg-surface" />
      </div>
      <div className="mt-3 flex h-[2.2rem] items-center sm:h-[3rem]">
        <div className="h-8 w-80 max-w-full rounded-lg bg-surface sm:h-10" />
      </div>
      <div className="mt-4 h-12 max-w-xl rounded-xl bg-surface md:hidden" />
      <BrowseSkeleton />
    </div>
  );
}
