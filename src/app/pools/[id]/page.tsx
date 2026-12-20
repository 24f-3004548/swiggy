import type { Metadata } from "next";
import { Suspense } from "react";
import { PoolRoomSkeleton, PoolRoomView } from "@/components/pools/pool-room";

export const metadata: Metadata = { title: "Pool" };

export default function PoolPage({ params }: PageProps<"/pools/[id]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<PoolRoomSkeleton />}>
        {params.then(({ id }) => (
          <PoolRoomView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
