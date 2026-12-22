import type { Metadata } from "next";
import { ModerationListView } from "@/components/social/moderation-view";

export const metadata: Metadata = { title: "Safety reports", robots: { index: false } };

export default function ModerationPage() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <ModerationListView />
    </div>
  );
}
