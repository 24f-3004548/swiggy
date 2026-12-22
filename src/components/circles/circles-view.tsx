"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Check, EyeOff, UsersRound } from "lucide-react";
import { RequireHub } from "@/components/marketplace/require-hub";
import { memberLabel } from "@/components/social/format";
import { accessPanel, SocialGate, SocialHeader, SocialSkeleton } from "@/components/social/social-gate";
import { errorText, SocialProvider, useSocial } from "@/components/social/social-provider";
import { useSocialResource } from "@/components/social/use-social-resource";
import { StatePanel } from "@/components/ui/state-panel";
import { newRequestId } from "@/lib/client/social-api";
import type { Circle, CircleList } from "@/lib/client/social-types";

export function CirclesView() {
  return (
    <SocialProvider>
      <RequireHub fallback={<SocialSkeleton label="Loading circles" />}>
        {() => (
          <div className="space-y-8 pb-10">
            <SocialHeader
              title="Food Circles"
              intro="Optional groups that point you to meals, pools and events for things you care about. You never need a circle to order, and member counts stay hidden for small groups."
            />
            <SocialGate feature="Food Circles" skeleton={<SocialSkeleton label="Loading circles" />}>
              {() => <CircleLists />}
            </SocialGate>
          </div>
        )}
      </RequireHub>
    </SocialProvider>
  );
}

function CircleLists() {
  const { adapter, scope } = useSocial();
  const { state, reload, set } = useSocialResource(adapter, scope, "circles", (a) => a.listCircles());
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const requestRef = useRef<{ key: string; id: string } | null>(null);

  if (state.status === "loading") return <SocialSkeleton label="Loading circles" />;
  if (state.status === "error") {
    return (
      accessPanel(state, "Food Circles") ?? (
      <StatePanel
        tone="error"
        title="Couldn't load circles"
        body={state.message}
        action={{ label: "Try again", onClick: reload }}
        secondary={{ label: "Explore food", href: "/explore" }}
      />
      )
    );
  }

  const data: CircleList = state.data;

  const setHidden = async (circle: Circle, hidden: boolean) => {
    if (!adapter || busyRef.current) return;
    busyRef.current = true;
    setBusyId(circle.id);
    setError(null);
    const key = `${circle.id}:${hidden}`;
    if (requestRef.current?.key !== key) requestRef.current = { key, id: newRequestId() };
    try {
      const detail = await adapter.hideCircle(circle.id, { hidden, requestId: requestRef.current.id });
      requestRef.current = null;
      set({ circles: data.circles.map((c) => (c.id === circle.id ? detail.circle : c)) });
      setAnnouncement(hidden ? `${circle.name} hidden. Find it under Hidden circles to show it again.` : `${circle.name} is visible again.`);
    } catch (err) {
      setError(errorText(err, "Couldn't update. Try again."));
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const mine = data.circles.filter((c) => c.joined && !c.hidden);
  const discover = data.circles.filter((c) => !c.joined && !c.hidden);
  const hidden = data.circles.filter((c) => c.hidden);

  const hide = (circle: Circle) => void setHidden(circle, true);

  return (
    <div className="space-y-10">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {error ? (
        <p role="alert" className="text-sm font-medium text-error">
          {error}
        </p>
      ) : null}
      {state.stale ? (
        <p role="status" className="text-sm text-warning">
          Showing the last circles we loaded.{" "}
          <button type="button" onClick={reload} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
            Refresh
          </button>
        </p>
      ) : null}

      {mine.length > 0 ? (
        <section aria-labelledby="my-circles">
          <h2 id="my-circles" className="text-2xl font-semibold tracking-tight">
            Your circles
          </h2>
          <CircleGrid circles={mine} label="Your circles" busyId={busyId} onHide={hide} />
        </section>
      ) : null}

      <section aria-labelledby="discover-circles">
        <h2 id="discover-circles" className="text-2xl font-semibold tracking-tight">
          Discover circles
        </h2>
        {discover.length === 0 ? (
          <p className="mt-2 text-[15px] text-secondary">You&apos;ve seen every circle at this hub.</p>
        ) : (
          <CircleGrid circles={discover} label="Discover circles" busyId={busyId} onHide={hide} />
        )}
      </section>

      {hidden.length > 0 ? (
        <section aria-labelledby="hidden-circles">
          <h2 id="hidden-circles" className="text-xl font-semibold tracking-tight">
            Hidden circles
          </h2>
          <p className="mt-1 text-[15px] text-secondary">Hidden circles don&apos;t appear in discovery or suggestions.</p>
          <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
            {hidden.map((circle) => (
              <li key={circle.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="text-[15px] font-medium">{circle.name}</span>
                <button
                  type="button"
                  onClick={() => void setHidden(circle, false)}
                  disabled={busyId === circle.id}
                  aria-label={`Show ${circle.name} again`}
                  className="inline-flex h-11 items-center rounded-xl px-3 text-sm font-medium underline underline-offset-4 hover:bg-elevated disabled:opacity-60"
                >
                  Show again
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function CircleGrid({
  circles,
  label,
  busyId,
  onHide,
}: {
  circles: Circle[];
  label: string;
  busyId: string | null;
  onHide: (circle: Circle) => void;
}) {
  return (
    <ul aria-label={label} className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {circles.map((circle) => (
        <li key={circle.id}>
          <CircleCard circle={circle} busy={busyId === circle.id} onHide={() => onHide(circle)} />
        </li>
      ))}
    </ul>
  );
}

function CircleCard({ circle, busy, onHide }: { circle: Circle; busy: boolean; onHide: () => void }) {
  const headingId = `circle-${circle.id}`;
  return (
    <article
      aria-labelledby={headingId}
      className={`relative flex h-full flex-col rounded-2xl border p-5 transition-colors hover:border-foreground ${
        circle.joined ? "border-foreground" : "border-border"
      }`}
    >
      <h3 id={headingId} className="text-lg leading-snug font-semibold tracking-tight">
        <Link href={`/circles/${encodeURIComponent(circle.id)}`} className="after:absolute after:inset-0">
          {circle.name}
        </Link>
      </h3>
      <p className="mt-1 text-[15px] text-secondary">{circle.description}</p>
      <p className="mt-3 flex items-center gap-2 text-sm">
        <UsersRound aria-hidden="true" className="size-4 text-secondary" />
        {memberLabel(circle.memberCount)}
      </p>
      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        {circle.joined ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium">
            <Check aria-hidden="true" className="size-4 text-brand" strokeWidth={2.5} />
            Joined
          </span>
        ) : (
          <span aria-hidden="true" className="text-[15px] font-semibold underline underline-offset-4">
            View circle
          </span>
        )}
        <button
          type="button"
          onClick={onHide}
          disabled={busy}
          aria-label={`Hide ${circle.name}`}
          className="relative z-10 inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-secondary transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-60"
        >
          <EyeOff aria-hidden="true" className="size-4" />
          Hide
        </button>
      </div>
    </article>
  );
}
