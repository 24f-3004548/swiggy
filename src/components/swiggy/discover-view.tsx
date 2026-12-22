"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Search, Star, Store } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { usePreferences } from "@/components/use-preferences";
import { ApiError } from "@/lib/client/api";
import { swiggyApi, type SwiggyRestaurant, type SwiggyRestaurantList } from "@/lib/client/swiggy-api";
import { TISS_CAMPUSES } from "@/lib/demo/fixture";
import { PoweredBySwiggy, SwiggyConnectionCard } from "./swiggy-connection";
import { useSwiggy } from "./use-swiggy";

type Listing =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; data: SwiggyRestaurantList }
  | { kind: "error"; message: string; retryAfter?: number };

/** Listing failures, in words. Nothing invented fills the gap. */
function listingError(error: unknown): string {
  if (!(error instanceof ApiError)) return "Couldn't load live listings. Try again.";
  switch (error.code) {
    case "location_unavailable":
      return "Swiggy couldn't use this campus location. Try the other campus.";
    case "rate_limited": {
      const seconds = (error.body as { error?: { retryAfterSeconds?: unknown } } | null)?.error?.retryAfterSeconds;
      return typeof seconds === "number" && seconds > 0
        ? `Swiggy asked us to slow down. Try again in ${Math.ceil(seconds)} seconds.`
        : "Swiggy asked us to slow down. Try again in a minute.";
    }
    case "swiggy_unavailable":
      return "Swiggy isn't responding right now, or this deployment isn't approved for live access yet.";
    default:
      return error.status === 0 ? "Couldn't reach Quad. Check your connection." : "Couldn't load live listings. Try again.";
  }
}

export function useCampusChoice() {
  const { state } = usePreferences();
  const current = state.status === "ready" ? state.preferences.campusId : null;
  const fallback = TISS_CAMPUSES[0]?.id ?? "tiss-main";
  return TISS_CAMPUSES.some((c) => c.id === current) ? (current as string) : fallback;
}

export function DiscoverView() {
  const swiggy = useSwiggy();
  const preferred = useCampusChoice();
  const [campusId, setCampusId] = useState<string | null>(null);
  const activeCampus = campusId ?? preferred;
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [listing, setListing] = useState<Listing>({ kind: "idle" });
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const searchId = useId();
  const connected = swiggy.view.kind === "ready" && swiggy.view.status.state === "connected";
  const { markState } = swiggy;

  useEffect(() => {
    if (!connected || !submitted.trim()) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show progress for the new request
    setListing({ kind: "loading" });
    swiggyApi.restaurants(activeCampus, submitted.trim(), null, abort.signal).then(
      (data) => setListing({ kind: "ready", data }),
      (error: unknown) => {
        if (error instanceof ApiError && error.code === "aborted") return;
        if (error instanceof ApiError && error.code === "swiggy_expired") return markState("expired");
        if (error instanceof ApiError && error.code === "swiggy_not_connected") return markState("disconnected");
        setListing({ kind: "error", message: listingError(error) });
      },
    );
    return () => abort.abort();
  }, [connected, activeCampus, submitted, markState, attempt]);

  return (
    <div className="space-y-8 pb-12">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Live on Swiggy</h1>
          <PoweredBySwiggy />
        </div>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-secondary">
          Read-only listings from Swiggy near TISS. You can browse them here, but they can&apos;t be ordered through
          Quad. Campus pools and checkout use{" "}
          <Link href="/" className="font-medium text-foreground underline underline-offset-4">
            Quad&apos;s demo restaurants
          </Link>
          .
        </p>
      </header>

      <SwiggyConnectionCard swiggy={swiggy} returnTo="/discover" />

      {connected ? (
        <section aria-labelledby="live-title" className="space-y-5">
          <h2 id="live-title" className="sr-only">
            Live restaurants
          </h2>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <fieldset className="min-w-0">
              <legend className="text-sm font-medium">Near</legend>
              <div className="mt-1 flex gap-2">
                {TISS_CAMPUSES.map((campus) => (
                  <label
                    key={campus.id}
                    className="inline-flex h-11 cursor-pointer items-center rounded-xl border border-border-strong px-4 text-[15px] has-checked:border-foreground has-checked:bg-foreground has-checked:text-background"
                  >
                    <input
                      type="radio"
                      name="discover-campus"
                      value={campus.id}
                      checked={activeCampus === campus.id}
                      onChange={() => setCampusId(campus.id)}
                      className="sr-only"
                    />
                    {campus.shortName ?? campus.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <form
              role="search"
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const value = query.trim();
                setSubmitted(value);
                if (!value) setListing({ kind: "idle" });
              }}
            >
              <label htmlFor={searchId} className="sr-only">
                Search live Swiggy restaurants
              </label>
              <div className="relative min-w-0 flex-1">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-secondary" />
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Biryani, dosa, chai…"
                  maxLength={80}
                  className="h-11 w-full rounded-xl border border-border-strong bg-background pr-3 pl-9 text-[15px]"
                />
              </div>
              <button type="submit" className="inline-flex h-11 items-center rounded-xl bg-foreground px-4 text-[15px] font-semibold text-background">
                Search
              </button>
            </form>
          </div>
          <p className="text-sm text-secondary">
            Swiggy gets the campus reference point, never your own location. Times and prices are shown exactly as
            Swiggy reports them.
          </p>
          <Listings listing={listing} campusId={activeCampus} onRetry={() => setAttempt((n) => n + 1)} />
        </section>
      ) : (
        <section aria-labelledby="sim-title" className="rounded-2xl bg-elevated p-5 sm:p-6">
          <h2 id="sim-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            Browse demo restaurants meanwhile
            <DemoBadge />
          </h2>
          <p className="mt-1 text-[15px] text-secondary">Quad&apos;s simulated restaurants, pools and checkout work without Swiggy.</p>
          <Link href="/explore" className="mt-3 inline-flex h-11 items-center font-medium underline underline-offset-4">
            Explore demo restaurants
          </Link>
        </section>
      )}
    </div>
  );
}

function Listings({ listing, campusId, onRetry }: { listing: Listing; campusId: string; onRetry: () => void }) {
  if (listing.kind === "idle") {
    return <p className="text-[15px] text-secondary">Search for a dish or restaurant to see live Swiggy listings.</p>;
  }
  if (listing.kind === "loading") {
    return (
      <ul aria-busy="true" aria-label="Loading live listings" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="h-[7.5rem] rounded-2xl bg-surface motion-safe:animate-pulse" />
        ))}
      </ul>
    );
  }
  if (listing.kind === "error") {
    return (
      <div role="alert" className="rounded-2xl border border-border p-5">
        <p className="text-[15px]">{listing.message}</p>
        <button type="button" onClick={onRetry} className="mt-3 inline-flex h-11 items-center font-medium underline underline-offset-4">
          Try again
        </button>
      </div>
    );
  }
  const { data } = listing;
  if (data.restaurants.length === 0) {
    return <p className="text-[15px] text-secondary">Swiggy returned no restaurants for this search near {data.location.label}.</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-secondary" aria-live="polite">
        {data.restaurants.length} live {data.restaurants.length === 1 ? "listing" : "listings"} near {data.location.label} ·
        fetched {new Date(data.fetchedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.restaurants.map((r, i) => (
          <li key={r.providerId ?? `${r.name}-${i}`}>
            <LiveRestaurantCard restaurant={r} campusId={campusId} />
          </li>
        ))}
      </ul>
      <PoweredBySwiggy className="pt-2" />
    </div>
  );
}

const AVAILABILITY = { open: "Open", closed: "Closed", unavailable: "Availability unavailable", unknown: "Availability unavailable" } as const;

function LiveRestaurantCard({ restaurant: r, campusId }: { restaurant: SwiggyRestaurant; campusId: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  const body = (
    <article aria-label={r.name} className="flex h-full gap-3 rounded-2xl border border-border p-3 transition-colors hover:border-border-strong">
      <div className="relative size-24 shrink-0 overflow-hidden rounded-xl bg-surface">
        {r.imageUrl && !imageFailed ? (
          // Provider images are passed through as Swiggy supplies them.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.imageUrl} alt="" loading="lazy" decoding="async" onError={() => setImageFailed(true)} className="size-full object-cover" />
        ) : (
          <Store aria-hidden="true" className="absolute inset-0 m-auto size-7 text-secondary" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
          Live Swiggy listing
        </p>
        <h3 className="truncate font-semibold">{r.name}</h3>
        <p className="truncate text-sm text-secondary">{[r.cuisines.slice(0, 3).join(", "), r.areaName].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-secondary tabular-nums">
          {r.rating !== null ? (
            <span className="inline-flex items-center gap-0.5 text-foreground">
              <Star aria-hidden="true" className="size-3.5" />
              {r.rating.toFixed(1)}
            </span>
          ) : null}
          {r.deliveryTime.range ?? (r.deliveryTime.minutes !== null ? `${r.deliveryTime.minutes} min` : null)}
          {r.costForTwo ? <span>{r.costForTwo}</span> : null}
        </p>
        <p className={`mt-1 text-xs ${r.availability === "open" ? "text-success" : "text-secondary"}`}>{AVAILABILITY[r.availability]}</p>
      </div>
    </article>
  );
  if (!r.providerId) return body;
  return (
    <Link href={`/discover/${encodeURIComponent(r.providerId)}?campusId=${encodeURIComponent(campusId)}`} className="block h-full">
      {body}
    </Link>
  );
}
