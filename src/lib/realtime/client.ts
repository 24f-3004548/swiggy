"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { INVALIDATION_EVENT, type InvalidationKind, type InvalidationTopic } from "./types";

/**
 * Private-channel invalidation for account mode (issue #5). A signal only
 * says "something changed"; handlers refetch through the authorized API and
 * must be idempotent, because signals can repeat or arrive out of order.
 * Polling stays the baseline: this reports `live: false` whenever the socket
 * is unavailable and refetches once after every (re)subscribe to recover
 * missed changes.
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

export type SubscriptionOptions = {
  /** Only these kinds trigger a refetch; all kinds when omitted. */
  kinds?: readonly InvalidationKind[];
  /** Called once per burst of signals (debounced) and after each subscribe. */
  onInvalidate: () => void;
  /** True while signals are flowing; false means rely on polling. */
  onStatus?: (live: boolean) => void;
  debounceMs?: number;
};

/** Subscribes to one private topic. Returns an unsubscribe function; call it on unmount, hub change and sign-out. */
export function subscribeInvalidation(topic: InvalidationTopic, options: SubscriptionOptions): () => void {
  const supabase = browserClient();
  if (!supabase) {
    options.onStatus?.(false);
    return () => {};
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const invalidate = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!closed) options.onInvalidate();
    }, options.debounceMs ?? 250);
  };

  let channel: RealtimeChannel | null = null;
  // Private channels authorize with the signed-in session's access token.
  void supabase.realtime.setAuth().then(() => {
    if (closed) return;
    channel = supabase
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: INVALIDATION_EVENT }, ({ payload }) => {
        const kind = (payload as { kind?: unknown } | undefined)?.kind;
        if (!options.kinds || options.kinds.includes(kind as InvalidationKind)) invalidate();
      })
      .subscribe((status) => {
        options.onStatus?.(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") invalidate();
      });
  });

  return () => {
    closed = true;
    clearTimeout(timer);
    if (channel) void supabase.removeChannel(channel);
  };
}

/** Removes every channel, e.g. on sign-out, so no stale subscription survives an account switch. */
export async function closeAllInvalidation(): Promise<void> {
  const supabase = browserClient();
  if (supabase) await supabase.removeAllChannels();
}
