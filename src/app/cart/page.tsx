import type { Metadata } from "next";
import { CartView } from "@/components/cart/cart-view";

export const metadata: Metadata = { title: "Cart" };

export default function CartPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-8 pb-10 sm:px-6 lg:px-8 lg:pt-10">
      <CartView />
    </div>
  );
}
