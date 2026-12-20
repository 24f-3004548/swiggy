import type { Metadata } from "next";
import { Suspense } from "react";
import { ExploreSkeleton, ExploreView } from "@/components/explore/explore-view";

export const metadata: Metadata = { title: "Explore" };

export default function ExplorePage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense fallback={<ExploreSkeleton />}>
        <ExploreView />
      </Suspense>
    </div>
  );
}
