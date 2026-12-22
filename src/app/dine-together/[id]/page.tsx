import type { Metadata } from "next";
import { Suspense } from "react";
import { EventDetailSkeleton, EventDetailView } from "@/components/dine-together/event-detail-view";

export const metadata: Metadata = { title: "Meal" };

export default function MealPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<EventDetailSkeleton />}>
        {params.then(({ id }) => (
          <EventDetailView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
