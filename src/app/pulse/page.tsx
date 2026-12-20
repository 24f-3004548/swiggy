import type { Metadata } from "next";
import { PulseView } from "@/components/pulse/pulse-view";

export const metadata: Metadata = { title: "Campus Pulse" };

export default function PulsePage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <PulseView />
    </div>
  );
}
