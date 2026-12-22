import type { Metadata } from "next";
import { Suspense } from "react";
import { CampusView } from "@/components/campus/campus-view";

export const metadata: Metadata = { title: "Campus map" };

export default function CampusPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 pb-12 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense fallback={<div aria-busy="true" aria-label="Loading campus map" className="h-96" />}>
        <CampusView />
      </Suspense>
    </div>
  );
}
