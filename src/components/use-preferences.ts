"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  PREFERENCES_STORAGE_KEY,
  parseStoredPreferences,
  serializePreferences,
  type Preferences,
} from "@/lib/demo/preferences";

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
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "ready"; preferences: Preferences };

/** Writes preferences. Returns false when the browser refuses to store them. */
export function savePreferences(preferences: Preferences): boolean {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, serializePreferences(preferences));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function usePreferences() {
  const raw = useSyncExternalStore(subscribe, readSnapshot, readServerSnapshot);
  const state = useMemo<PreferencesState>(
    () => (raw === undefined ? { status: "loading" } : parseStoredPreferences(raw)),
    [raw],
  );

  const setHub = useCallback(
    (hubId: string) =>
      state.status === "ready" ? savePreferences({ ...state.preferences, hubId }) : false,
    [state],
  );

  return { state, setHub };
}
