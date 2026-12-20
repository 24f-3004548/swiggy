"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Optional Realtime invalidation for account mode. A change notification on a
 * hub's pools only tells the client to refetch through the authorized API; the
 * payload is ignored. Polling stays the baseline: this returns a no-op when
 * accounts are not configured, and reports `live: false` when the socket is
 * unavailable (the reduced local stack runs without Realtime).
 */

let client: SupabaseClient | null | undefined;

function browserClient(): SupabaseClient | null {
  if (client !== undefined) return client;
  // Literal reads so Next inlines the public values into the browser bundle.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  client = url && key ? createBrowserClient(url, key) : null;
  return client;
}

export type InvalidationOptions = {
  /** Called after any pool at the hub changes. Debounced. */
  onInvalidate: () => void;
  /** True while notifications are flowing; false means rely on polling. */
  onStatus?: (live: boolean) => void;
  debounceMs?: number;
};

export function subscribePoolInvalidation(hubId: string, options: InvalidationOptions): () => void {
  const supabase = browserClient();
  if (!supabase) {
    options.onStatus?.(false);
    return () => {};
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const invalidate = () => {
    clearTimeout(timer);
    timer = setTimeout(options.onInvalidate, options.debounceMs ?? 250);
  };

  const channel = supabase
    .channel(`pools:${hubId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "pools", filter: `hub_id=eq.${hubId}` },
      invalidate,
    )
    .subscribe((status) => {
      options.onStatus?.(status === "SUBSCRIBED");
      // Catch up on anything missed while disconnected.
      if (status === "SUBSCRIBED") invalidate();
    });

  return () => {
    clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}
