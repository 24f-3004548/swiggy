"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Settings2 } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { StatePanel } from "@/components/ui/state-panel";
import type { SocialSettings } from "@/lib/client/social-types";
import { useSocial } from "./social-provider";
import type { Resource } from "./use-social-resource";

/** The campus flag is off (403 social_disabled). Nothing the student can change. */
export function CampusOffPanel({ feature, headingLevel = 2 }: { feature: string; headingLevel?: 1 | 2 }) {
  return (
    <StatePanel
      headingLevel={headingLevel}
      title="Social features are off"
      body={`${feature} isn't available at your campus yet. Ordering, pools and Food Guide work as usual.`}
      action={{ label: "Explore food", href: "/explore" }}
    />
  );
}

/**
 * Account-mode answers that aren't ordinary failures: 403 social_disabled,
 * 401 (sign in) and 403 forbidden (access). Null for anything else.
 */
export function accessPanel<T>(state: Resource<T>, feature: string, headingLevel: 1 | 2 = 2): ReactNode {
  if (state.status !== "error") return null;
  if (state.code === 403 && state.errorCode === "social_disabled") {
    return <CampusOffPanel feature={feature} headingLevel={headingLevel} />;
  }
  if (state.code === 401) {
    return (
      <StatePanel
        headingLevel={headingLevel}
        title="Your session ended"
        body="Sign in again to continue."
        action={{ label: "Sign in", href: "/login" }}
      />
    );
  }
  if (state.code === 403) {
    return (
      <StatePanel
        headingLevel={headingLevel}
        title="You don't have access to this"
        body={state.message}
        action={{ label: "Explore food", href: "/explore" }}
      />
    );
  }
  return null;
}

export function SocialSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="grid gap-4 motion-safe:animate-pulse sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="h-44 rounded-2xl bg-surface" />
      ))}
    </div>
  );
}

/** Page title with the simulation label and a route to social settings. */
export function SocialHeader({ title, intro, back }: { title: string; intro: ReactNode; back?: ReactNode }) {
  const { simulated } = useSocial();
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back}
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {title}
          {simulated ? <DemoBadge label="Simulated" /> : null}
        </h1>
        <div className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-secondary">{intro}</div>
      </div>
      <SettingsLink />
    </header>
  );
}

export function SettingsLink() {
  return (
    <Link
      href="/settings/social"
      className="inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong px-4 text-[15px] font-medium transition-colors hover:bg-elevated"
    >
      <Settings2 aria-hidden="true" className="size-4" />
      Privacy and safety
    </Link>
  );
}

/**
 * Renders discovery only once safety settings have loaded and social is on.
 * If settings are missing or failed, nothing social is shown. Ordering never
 * depends on this gate.
 */
export function SocialGate({
  feature,
  skeleton,
  children,
  headingLevel = 2,
}: {
  feature: string;
  headingLevel?: 1 | 2;
  skeleton: ReactNode;
  children: (settings: SocialSettings) => ReactNode;
}) {
  const { settings, reloadSettings } = useSocial();
  switch (settings.status) {
    case "loading":
      return skeleton;
    case "signed-out":
      return (
        <StatePanel
          headingLevel={headingLevel}
          title={`Sign in to use ${feature}`}
          body="Ordering and pools work without social features."
          action={{ label: "Sign in", href: "/login" }}
          secondary={{ label: "Explore food", href: "/explore" }}
        />
      );
    case "campus-off":
      return <CampusOffPanel feature={feature} headingLevel={headingLevel} />;
    case "error":
      return (
        <StatePanel
          headingLevel={headingLevel}
          tone="error"
          title="Couldn't load your safety settings"
          body={`${feature} stays hidden until your block list and visibility settings load. Ordering still works.`}
          action={{ label: "Try again", onClick: reloadSettings }}
          secondary={{ label: "Explore food", href: "/explore" }}
        />
      );
    case "ready":
      if (!settings.settings.enabled) {
        return (
          <StatePanel
            headingLevel={headingLevel}
            title="Social features are off"
            body={`You turned off social features, so ${feature} is hidden. Ordering, pools and Food Guide work as usual.`}
            action={{ label: "Open social settings", href: "/settings/social" }}
            secondary={{ label: "Explore food", href: "/explore" }}
          />
        );
      }
      return children(settings.settings);
  }
}
