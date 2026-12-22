"use client";

import { useEffect, useRef } from "react";
import type { InvalidationKind, InvalidationTopic } from "@/lib/realtime/types";
import { subscribeInvalidation } from "@/lib/realtime/client";

/**
 * Refetches when Worker B's private realtime channel says something changed.
 * Account mode only: pass a null topic in demo mode. Polling stays the
 * baseline; signals carry no data, so the refetch goes through the authorized API.
 */
export function useInvalidation(
  topic: InvalidationTopic | null,
  kinds: readonly InvalidationKind[],
  onInvalidate: () => void,
) {
  const handler = useRef(onInvalidate);
  useEffect(() => {
    handler.current = onInvalidate;
  });
  const kindKey = kinds.join(",");
  useEffect(() => {
    if (!topic) return;
    return subscribeInvalidation(topic, {
      kinds: kindKey.split(",") as InvalidationKind[],
      onInvalidate: () => handler.current(),
    });
  }, [topic, kindKey]);
}
