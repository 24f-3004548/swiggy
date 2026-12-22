import type { Metadata } from "next";
import { DineTogetherView } from "@/components/dine-together/dine-together-view";

export const metadata: Metadata = { title: "DineTogether" };

export default function DineTogetherPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <DineTogetherView />
    </div>
  );
}
