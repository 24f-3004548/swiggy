import { Suspense } from "react";
import { RestaurantSkeleton, RestaurantView } from "@/components/restaurant/restaurant-view";

export default function RestaurantPage({ params }: PageProps<"/restaurant/[id]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
      <Suspense fallback={<RestaurantSkeleton />}>
        {params.then(({ id }) => (
          <RestaurantView id={id} />
        ))}
      </Suspense>
    </div>
  );
}
