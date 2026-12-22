"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { PreferredLanguage } from "@/lib/profile/types";
import { useAccountPreferenceSync } from "./appearance";

export const LANGUAGE_KEY = "quad:language";
const EVENT = "quad:language-change";

export const LANGUAGE_OPTIONS: readonly { id: PreferredLanguage; label: string; hint: string }[] = [
  { id: "en", label: "English", hint: "Default" },
  { id: "hi", label: "हिन्दी", hint: "Hindi" },
  { id: "hinglish", label: "Hinglish", hint: "Hindi in Latin script" },
];

function read(): PreferredLanguage {
  try {
    const raw = localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGE_OPTIONS.find((option) => option.id === raw)?.id ?? "en";
  } catch {
    return "en";
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === LANGUAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onChange);
  };
}

/** Preferred language for the Food Guide, kept in this browser and synced to an account. */
export function useLanguage() {
  const language = useSyncExternalStore(subscribe, read, () => null);
  const sync = useAccountPreferenceSync();
  const setLanguage = useCallback(
    (next: PreferredLanguage) => {
      try {
        localStorage.setItem(LANGUAGE_KEY, next);
      } catch {
        // Storage blocked: the account copy (if any) still updates.
      }
      window.dispatchEvent(new Event(EVENT));
      sync({ language: next });
    },
    [sync],
  );
  return { language, setLanguage };
}
