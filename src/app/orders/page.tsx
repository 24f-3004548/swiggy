import type { Metadata } from "next";
import { OrdersView } from "@/components/orders/order-view";

export const metadata: Metadata = { title: "Orders" };

export default function OrdersPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <OrdersView />
    </div>
  );
}
