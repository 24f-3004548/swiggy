import type { Metadata } from "next";
import { Suspense } from "react";
import { RoutinesSkeleton, RoutinesView } from "@/components/routines/routines-view";

export const metadata: Metadata = { title: "Routines" };

export default function RoutinesPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 pb-12 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense fallback={<RoutinesSkeleton />}>
        <RoutinesView />
      </Suspense>
    </div>
  );
}
