import type { Metadata } from "next";
import { AdminResourceView } from "@/components/admin/admin-resource-view";

export const metadata: Metadata = { title: "Restaurants" };

export default function Page() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-8 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <AdminResourceView entity="restaurants" />
    </div>
  );
}
