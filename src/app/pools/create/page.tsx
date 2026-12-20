import type { Metadata } from "next";
import { Suspense } from "react";
import { CreatePoolView } from "@/components/pools/create-pool-view";
import { PoolsSkeleton } from "@/components/pools/pools-view";

export const metadata: Metadata = { title: "Start a pool" };

export default function CreatePoolPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<PoolsSkeleton />}>
        <CreatePoolView />
      </Suspense>
    </div>
  );
}
