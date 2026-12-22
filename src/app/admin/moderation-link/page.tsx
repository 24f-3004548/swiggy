import type { Metadata } from "next";
import { ModerationLinkView } from "@/components/admin/moderation-link-view";

export const metadata: Metadata = { title: "Moderation" };

export default function Page() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-8 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <ModerationLinkView />
    </div>
  );
}
