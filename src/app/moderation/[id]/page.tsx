import type { Metadata } from "next";
import { Suspense } from "react";
import { ModerationReportView } from "@/components/social/moderation-view";

export const metadata: Metadata = { title: "Review report", robots: { index: false } };

export default function ModerationReportPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<div aria-busy="true" aria-label="Loading report" className="h-64 rounded-2xl bg-surface" />}>
        {params.then(({ id }) => (
          <ModerationReportView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
