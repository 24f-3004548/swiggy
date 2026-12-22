import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleDetailView } from "@/components/circles/circle-detail-view";

export const metadata: Metadata = { title: "Circle" };

export default function CirclePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<div aria-busy="true" aria-label="Loading circle" className="h-64 rounded-2xl bg-surface" />}>
        {params.then(({ id }) => (
          <CircleDetailView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
