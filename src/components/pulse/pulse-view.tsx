"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Users } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { RequireHub } from "@/components/marketplace/require-hub";
import { usePools } from "@/components/pools/pools-provider";
import { useNow } from "@/components/pools/use-now";
import { StatePanel } from "@/components/ui/state-panel";
import { api } from "@/lib/client/api";
import type { Pool, PulseEvent } from "@/lib/client/pool-types";
import type { PoolsAdapter } from "@/lib/client/pools";
import type { Campus, Hub } from "@/lib/demo/fixture";
import { hubLabelById } from "@/lib/client/campus";

type HubFeed = { hub: Hub; events: PulseEvent[]; pools: Pool[]; names: Map<string, string> };
type FeedState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; feeds: HubFeed[]; partial: boolean };

const PULSE_POLL_MS = 30_000;

export function PulseView() {
  return (
    <RequireHub fallback={<PulseSkeleton />}>{({ campus, hub }) => <CampusPulse campus={campus} current={hub} />}</RequireHub>
  );
}

function PulseSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading Campus Pulse" className="space-y-3 motion-safe:animate-pulse">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="h-16 rounded-xl bg-surface" />
      ))}
    </div>
  );
}

async function loadHub(adapter: PoolsAdapter, hub: Hub): Promise<HubFeed> {
  const [pulse, list, catalog] = await Promise.all([
    adapter.pulse(hub.id),
    adapter.list(hub.id).catch(() => ({ pools: [] as Pool[] })),
    api.getCatalog(hub.id).catch(() => null),
  ]);
  return {
    hub,
    events: pulse.events,
    pools: list.pools,
    names: new Map(catalog?.restaurants.map((r) => [r.id, r.name]) ?? []),
  };
}

function age(occurredAt: string, now: number) {
  const minutes = Math.floor((now - Date.parse(occurredAt)) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

function CampusPulse({ campus, current }: { campus: Campus; current: Hub }) {
  const { adapter, serverNow } = usePools();
  const [state, setState] = useState<FeedState>({ status: "loading" });
  const now = useNow(30_000);
  const simulated = adapter?.kind === "demo";

  const load = useCallback(async () => {
    if (!adapter) return;
    const results = await Promise.allSettled(campus.hubs.map((hub) => loadHub(adapter, hub)));
    const feeds = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (feeds.length === 0) {
      setState({ status: "error", message: "Couldn't load campus activity." });
      return;
    }
    setState({ status: "ready", feeds, partial: feeds.length < results.length });
  }, [adapter, campus]);

  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (!cancelled && document.visibilityState === "visible") void load();
    };
    tick();
    const id = window.setInterval(tick, PULSE_POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const header = (
    <header>
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        Campus Pulse
        {simulated ? <DemoBadge label="Simulated activity" /> : null}
      </h1>
      <p className="mt-2 max-w-xl text-[15px] text-secondary">
        Recent pooling at {campus.name}. Counts only: no names, rooms or individual orders, and very small groups are
        left out.
      </p>
    </header>
  );

  if (state.status === "loading" || now === null) {
    return (
      <div className="space-y-8">
        {header}
        <PulseSkeleton />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="space-y-8">
        {header}
        <StatePanel
          tone="error"
          title={state.message}
          action={{ label: "Try again", onClick: () => void load() }}
          secondary={{ label: "See pools", href: "/pools" }}
        />
      </div>
    );
  }

  const nowMs = serverNow(now);
  const rows = state.feeds
    .flatMap((feed) =>
      feed.events.map((event) => {
        const open = feed.pools.find(
          (p) => p.restaurantId === event.restaurantId && p.status === "OPEN" && Date.parse(p.closesAt) > nowMs,
        );
        return { event, hub: feed.hub, name: feed.names.get(event.restaurantId) ?? "A restaurant", open };
      }),
    )
    .sort((a, b) => b.event.occurredAt.localeCompare(a.event.occurredAt));

  return (
    <div className="space-y-8">
      {header}
      {state.partial ? (
        <p role="status" className="rounded-xl bg-elevated px-4 py-3 text-[15px] text-secondary">
          Some hubs couldn&apos;t be loaded. Showing the rest.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <StatePanel
          title="No recent pooling on campus"
          body="Activity from the last two hours appears here."
          action={{ label: "Start a pool", href: "/pools/create" }}
          secondary={{ label: "See pools", href: "/pools" }}
        />
      ) : (
        <ol className="max-w-2xl divide-y divide-border border-y border-border">
          {rows.map(({ event, hub, name, open }) => (
            <li key={event.id} className="flex items-center gap-4 py-4">
              <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface">
                <Users className="size-5 text-secondary" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px]">
                  <span className="font-semibold tabular-nums">{event.participants} students</span> pooled from{" "}
                  <span className="font-semibold">{name}</span>
                </p>
                <p className="text-sm text-secondary">
                  {hubLabelById(hub.id)}
                  {hub.id === current.id ? " · your hub" : ""} ·{" "}
                  <time dateTime={event.occurredAt}>{age(event.occurredAt, nowMs)}</time>
                </p>
              </div>
              {open && hub.id === current.id ? (
                <Link
                  href={`/pools/${open.id}`}
                  className="inline-flex h-10 shrink-0 items-center rounded-xl border border-border-strong px-3 text-sm font-semibold hover:border-foreground"
                >
                  View pool
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
