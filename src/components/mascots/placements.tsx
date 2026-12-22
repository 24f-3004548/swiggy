"use client";

import { useEffect, useRef, useState } from "react";
import { Mascot, type MascotMood } from "./mascot";

/**
 * Tango beside the fee ladder. Celebrates only when the server-confirmed
 * delivery fee for this pool actually dropped since the last confirmed value.
 */
export function PoolTango({ poolId, feePaise, className = "" }: { poolId: string; feePaise: number | null; className?: string }) {
  const previous = useRef<{ poolId: string; fee: number | null } | null>(null);
  const [mood, setMood] = useState<MascotMood>("idle");

  useEffect(() => {
    const last = previous.current;
    previous.current = { poolId, fee: feePaise };
    if (!last || last.poolId !== poolId || last.fee === null || feePaise === null || feePaise >= last.fee) return;
    setMood("celebrate");
    const done = window.setTimeout(() => setMood("idle"), 1600);
    return () => {
      window.clearTimeout(done);
      setMood("idle");
    };
  }, [poolId, feePaise]);

  return <Mascot character="tango" mood={mood} size={88} className={className} />;
}

/**
 * Baggy on the order page, only once the bag is at the hub or collected.
 * Celebrates once, the first time this page observes AT_HUB.
 */
export function OrderBaggy({ orderId, status, className = "" }: { orderId: string; status: string; className?: string }) {
  const seen = useRef<Set<string>>(new Set());
  const [mood, setMood] = useState<MascotMood>("idle");

  useEffect(() => {
    if (status !== "AT_HUB" || seen.current.has(orderId)) return;
    seen.current.add(orderId);
    setMood("celebrate");
    const done = window.setTimeout(() => setMood("idle"), 1600);
    return () => window.clearTimeout(done);
  }, [orderId, status]);

  if (status !== "AT_HUB" && status !== "COMPLETED") return null;
  return <Mascot character="baggy" mood={status === "COMPLETED" ? "wave" : mood} size={96} className={className} />;
}
