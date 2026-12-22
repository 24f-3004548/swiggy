import type { Metadata } from "next";
import { Suspense } from "react";
import { ZeroWaitSkeleton, ZeroWaitView } from "@/components/zero-wait/zero-wait-view";

export const metadata: Metadata = { title: "Zero-Wait" };

export default function ZeroWaitPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 pb-12 sm:px-6 lg:px-8 lg:pt-10">
      <Suspense fallback={<ZeroWaitSkeleton />}>
        <ZeroWaitView />
      </Suspense>
    </div>
  );
}
