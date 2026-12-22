import type { Metadata } from "next";
import { StaffView } from "@/components/staff/staff-view";

export const metadata: Metadata = { title: "Hub pickup" };

export default function Page() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-8 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <StaffView />
    </div>
  );
}
