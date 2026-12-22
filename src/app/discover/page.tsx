import type { Metadata } from "next";
import { Suspense } from "react";
import { DiscoverView } from "@/components/swiggy/discover-view";

export const metadata: Metadata = { title: "Live on Swiggy" };

export default function DiscoverPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense>
        <DiscoverView />
      </Suspense>
    </div>
  );
}
