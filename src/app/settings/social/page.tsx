import type { Metadata } from "next";
import { SocialSettingsView } from "@/components/social/social-settings-view";

export const metadata: Metadata = { title: "Privacy and safety" };

export default function SocialSettingsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <SocialSettingsView />
    </div>
  );
}
