import type { Metadata } from "next";
import { Suspense } from "react";
import { FoodGuideSkeleton, FoodGuideView } from "@/components/food-guide/food-guide-view";

export const metadata: Metadata = { title: "Food Guide" };

export default function FoodGuidePage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense fallback={<FoodGuideSkeleton />}>
        <FoodGuideView />
      </Suspense>
    </div>
  );
}
