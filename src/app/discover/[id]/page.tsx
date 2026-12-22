import type { Metadata } from "next";
import { Suspense } from "react";
import { LiveMenuView } from "@/components/swiggy/live-menu-view";

export const metadata: Metadata = { title: "Live menu" };

export default function LiveMenuPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ campusId?: string }>;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense fallback={<div aria-busy="true" className="h-40 rounded-2xl bg-surface motion-safe:animate-pulse" />}>
        {Promise.all([params, searchParams]).then(([{ id }, { campusId }]) => (
          <LiveMenuView id={id} campusId={campusId === "tiss-new" ? "tiss-new" : "tiss-main"} />
        ))}
      </Suspense>
    </div>
  );
}
