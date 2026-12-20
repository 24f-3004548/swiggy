import type { Metadata } from "next";
import { PoolsView } from "@/components/pools/pools-view";

export const metadata: Metadata = { title: "Pools" };

export default function PoolsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <PoolsView />
    </div>
  );
}
