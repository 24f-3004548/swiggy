import type { Metadata } from "next";
import { Suspense } from "react";
import { ReservationSkeleton, ReservationView } from "@/components/zero-wait/reservation-view";

export const metadata: Metadata = { title: "Scheduled pickup" };

export default function ReservationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-12 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<ReservationSkeleton />}>
        {params.then(({ id }) => (
          <ReservationView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
