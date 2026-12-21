"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  PREFERENCES_STORAGE_KEY,
  parseStoredPreferences,
  serializePreferences,
  type Preferences,
} from "@/lib/demo/preferences";
import { findHub } from "@/lib/demo/fixture";
import { sessionMode, useSession } from "@/components/session/session-provider";

const CHANGE_EVENT = "quad:preferences-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function readSnapshot(): string | null {
  try {
    return window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
  } catch {
    // Storage blocked (private mode, policy). Behave like a first visit.
    return null;
  }
}

// `undefined` marks the server render and first client pass, before storage is readable.
function readServerSnapshot(): undefined {
  return undefined;
}

export type PreferencesState =
  | { status: "loading" }
  | { status: "session-error"; message: string }
  /** Account mode without sign-in and no demo offered. */
  | { status: "signed-out" }
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "ready"; preferences: Preferences };

/** Demo-only local write. Returns false when the browser refuses to store it. */
function saveLocalPreferences(preferences: Preferences): boolean {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, serializePreferences(preferences));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

/**
 * Campus, hub and optional preferences for the current mode. Demo visitors use
 * this browser's storage; signed-in accounts use the server. The two never mix.
 */
export function usePreferences() {
  const { state: session, saveAccountPreferences } = useSession();
  const mode = sessionMode(session);
  const accountId =
    session.status === "ready" && session.session.signedIn ? (session.session.userId ?? "unknown") : null;
  const raw = useSyncExternalStore(subscribe, readSnapshot, readServerSnapshot);

  const state = useMemo<PreferencesState>(() => {
    switch (mode) {
      case "loading":
        return { status: "loading" };
      case "error":
        return {
          status: "session-error",
          message: session.status === "error" ? session.message : "",
        };
      case "signed-out":
        return { status: "signed-out" };
      case "account": {
        const preferences = session.status === "ready" ? session.session.preferences : null;
        if (!preferences) return { status: "empty" };
        // Server data is trusted, but the UI only knows the fixture's hubs.
        return findHub(preferences.campusId, preferences.hubId)
          ? { status: "ready", preferences }
          : { status: "invalid" };
      }
      case "demo":
        return raw === undefined ? { status: "loading" } : parseStoredPreferences(raw);
    }
  }, [mode, raw, session]);

  const save = useCallback(
    async (preferences: Preferences): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (mode === "account") return saveAccountPreferences(preferences);
      if (mode === "demo") {
        return saveLocalPreferences(preferences)
          ? { ok: true }
          : { ok: false, message: "Couldn't save. Try again." };
      }
      return { ok: false, message: "Sign in to save your campus." };
    },
    [mode, saveAccountPreferences],
  );

  const setHub = useCallback(
    (hubId: string) =>
      state.status === "ready"
        ? save({ ...state.preferences, hubId })
        : Promise.resolve({ ok: false as const, message: "Choose a campus first." }),
    [save, state],
  );

  return { state, mode, accountId, save, setHub };
}
