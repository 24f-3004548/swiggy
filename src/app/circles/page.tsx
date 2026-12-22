import type { Metadata } from "next";
import { CirclesView } from "@/components/circles/circles-view";

export const metadata: Metadata = { title: "Food Circles" };

export default function CirclesPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <CirclesView />
    </div>
  );
}
