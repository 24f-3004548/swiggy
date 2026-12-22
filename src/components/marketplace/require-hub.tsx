"use client";

import type { ReactNode } from "react";
import { useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { usePreferences } from "@/components/use-preferences";
import { findCampus, findHub, type Campus, type Hub } from "@/lib/demo/fixture";
import type { Preferences } from "@/lib/demo/preferences";

type Ready = { preferences: Preferences; campus: Campus; hub: Hub };

/**
 * Renders children only once a campus and hub are known for the current mode,
 * otherwise the matching loading, sign-in or setup state.
 */
export function RequireHub({
  children,
  fallback,
}: {
  children: (ready: Ready) => ReactNode;
  fallback: ReactNode;
}) {
  const { state } = usePreferences();
  const { retry } = useSession();

  switch (state.status) {
    case "loading":
      return fallback;
    case "session-error":
      return (
        <StatePanel
          tone="error"
          headingLevel={1}
          title="Couldn't load your session"
          body={state.message}
          action={{ label: "Try again", onClick: retry }}
          secondary={{ label: "Use the browser demo instead", href: "/login" }}
        />
      );
    case "signed-out":
      return (
        <StatePanel
          headingLevel={1}
          title="Sign in to see food at your campus"
          body="Or try the browser demo. It opens at TISS Main Campus · Main Gate and saves only on this device."
          action={{ label: "Sign in", href: "/login" }}
          secondary={{ label: "Try demo", href: "/login" }}
        />
      );
    case "empty":
    case "invalid":
      return (
        <StatePanel
          headingLevel={1}
          title="Choose a campus and pickup hub"
          body="Choose a campus and pickup hub to see nearby food."
          action={{ label: "Set up campus", href: "/onboarding" }}
        />
      );
    case "ready": {
      const campus = findCampus(state.preferences.campusId);
      const hub = findHub(state.preferences.campusId, state.preferences.hubId);
      if (!campus || !hub) return fallback;
      return children({ preferences: state.preferences, campus, hub });
    }
  }
}
