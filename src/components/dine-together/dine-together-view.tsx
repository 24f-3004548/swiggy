"use client";

import { ShieldCheck } from "lucide-react";
import { RequireHub } from "@/components/marketplace/require-hub";
import { accessPanel, SocialGate, SocialHeader, SocialSkeleton } from "@/components/social/social-gate";
import { SocialProvider, useSocial } from "@/components/social/social-provider";
import { useSocialResource } from "@/components/social/use-social-resource";
import { StatePanel } from "@/components/ui/state-panel";
import type { Hub } from "@/lib/demo/fixture";
import { EventCard } from "./event-card";
import { hubLabelById } from "@/lib/client/campus";

export function DineTogetherView() {
  return (
    <SocialProvider>
      <RequireHub fallback={<SocialSkeleton label="Loading meals" />}>
        {({ hub }) => <DineTogetherForHub hub={hub} />}
      </RequireHub>
    </SocialProvider>
  );
}

function DineTogetherForHub({ hub }: { hub: Hub }) {
  return (
    <div className="space-y-8 pb-10">
      <SocialHeader
        title="DineTogether"
        intro={
          <>
            Share a meal with other students near {hubLabelById(hub.id)}. Meals are hosted by your college, clubs or students at
            public cafés and dining halls. Join only what feels right, and leave any time.
          </>
        }
      />
      <SocialGate feature="DineTogether" skeleton={<SocialSkeleton label="Loading meals" />}>
        {() => <MealLists hubName={hubLabelById(hub.id)} />}
      </SocialGate>
    </div>
  );
}

function MealLists({ hubName }: { hubName: string }) {
  const { adapter, scope } = useSocial();
  const { state, reload } = useSocialResource(adapter, scope, "events", (a) => a.listEvents());

  if (state.status === "loading") return <SocialSkeleton label="Loading meals" />;
  if (state.status === "error") {
    return (
      accessPanel(state, "DineTogether") ?? (
      <StatePanel
        tone="error"
        title="Couldn't load meals"
        body={state.message}
        action={{ label: "Try again", onClick: reload }}
        secondary={{ label: "Explore food", href: "/explore" }}
      />
      )
    );
  }

  const events = state.data.events;
  const mine = events.filter((e) => e.joined && e.status !== "ended");
  const discover = events.filter((e) => !e.joined && e.status !== "ended");

  return (
    <div className="space-y-10">
      {state.stale ? (
        <p role="status" className="text-sm text-warning">
          Showing the last meals we loaded.{" "}
          <button type="button" onClick={reload} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
            Refresh
          </button>
        </p>
      ) : null}

      <section aria-labelledby="my-meals">
        <h2 id="my-meals" className="text-2xl font-semibold tracking-tight">
          Your upcoming meals
        </h2>
        {mine.length === 0 ? (
          <p className="mt-2 text-[15px] text-secondary">Meals you join will appear here.</p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {mine.map((event) => (
              <li key={event.id}>
                <EventCard event={event} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="discover-meals">
        <h2 id="discover-meals" className="text-2xl font-semibold tracking-tight">
          Meals near {hubName}
        </h2>
        {discover.length === 0 ? (
          <div className="mt-4">
            <StatePanel
              title="No meals open right now"
              body="Check back later, or order with a pool in the meantime."
              action={{ label: "See pools", href: "/pools" }}
            />
          </div>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {discover.map((event) => (
              <li key={event.id}>
                <EventCard event={event} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside aria-labelledby="dine-safety" className="max-w-2xl rounded-2xl bg-surface p-5">
        <h2 id="dine-safety" className="flex items-center gap-2 text-[17px] font-semibold">
          <ShieldCheck aria-hidden="true" className="size-5" />
          Meeting safely
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-secondary">
          <li>Every meal is at a public venue. Never share your room number.</li>
          <li>Open Seat is optional. Others only see your first name and initial if you turn it on.</li>
          <li>You can report a meal or a person, or block someone, from the meal page.</li>
        </ul>
      </aside>
    </div>
  );
}
