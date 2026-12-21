import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderSkeleton, OrderView } from "@/components/orders/order-view";

export const metadata: Metadata = { title: "Order" };

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<OrderSkeleton />}>
        {params.then(({ id }) => (
          <OrderView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
