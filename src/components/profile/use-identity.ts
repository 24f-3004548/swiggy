"use client";

import { sessionMode, useSession } from "@/components/session/session-provider";
import { usePreferences } from "@/components/use-preferences";
import { useMyAvatar } from "@/components/use-my-avatar";
import { findCampus, TISS_INSTITUTION } from "@/lib/demo/fixture";
import type { OpsRole } from "@/lib/operations/types";

export const DEMO_NAME = "Demo Student";

export type Identity = {
  mode: ReturnType<typeof sessionMode>;
  /** Display name, never invented: the account's own name or "Demo Student". */
  name: string;
  /** "TISS Mumbai", or the campus name for other fixtures. */
  place: string;
  /** "Main Campus · Main Gate" when a campus is chosen. */
  pickup: string | null;
  avatar: number | null;
  roles: OpsRole[];
};

/** Who is using Quad right now, for the profile row, menu and settings. */
export function useIdentity(): Identity {
  const { state } = useSession();
  const mode = sessionMode(state);
  const { state: prefs } = usePreferences();
  const avatar = useMyAvatar();

  const session = state.status === "ready" ? state.session : null;
  const ownName = mode === "account" ? session?.displayName?.trim() : null;

  let place = TISS_INSTITUTION.name;
  let pickup: string | null = null;
  if (prefs.status === "ready") {
    const campus = findCampus(prefs.preferences.campusId);
    const hub = campus?.hubs.find((h) => h.id === prefs.preferences.hubId);
    if (campus) {
      place = campus.institutionId === TISS_INSTITUTION.id ? TISS_INSTITUTION.name : campus.name;
      pickup = hub ? (campus.institutionId ? `${campus.shortName ?? campus.name} · ${hub.name}` : hub.name) : null;
    }
  }

  const roles = mode === "account" ? (session?.roles ?? (session?.role ? [session.role] : [])) : [];
  return { mode, name: ownName || DEMO_NAME, place, pickup, avatar, roles };
}

export function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "Q";
}
