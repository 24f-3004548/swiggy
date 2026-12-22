"use client";

import { useCallback, useSyncExternalStore } from "react";
import { THEME_EVENT, THEME_KEY, applyTheme, readThemeChoice, systemTheme, type ResolvedTheme, type ThemeChoice } from "@/lib/client/theme";

function subscribe(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_KEY) return;
    // Another tab changed the theme: mirror it here.
    applyTheme(readThemeChoice());
  };
  media.addEventListener("change", onChange);
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const choiceSnapshot = () => readThemeChoice();
const resolvedSnapshot = () => {
  const choice = readThemeChoice();
  return choice === "system" ? systemTheme() : choice;
};

/**
 * The current appearance. Server render returns null for `resolved`, so
 * components that differ by theme (like the moon/sun icon) render a neutral
 * placeholder until hydration and never mismatch.
 */
export function useTheme(): {
  choice: ThemeChoice | null;
  resolved: ResolvedTheme | null;
  setTheme: (choice: ThemeChoice) => void;
  toggle: () => void;
} {
  const choice = useSyncExternalStore(subscribe, choiceSnapshot, () => null);
  const resolved = useSyncExternalStore(subscribe, resolvedSnapshot, () => null);
  const setTheme = useCallback((next: ThemeChoice) => applyTheme(next), []);
  const toggle = useCallback(() => applyTheme(resolvedSnapshot() === "dark" ? "light" : "dark"), []);
  return { choice, resolved, setTheme, toggle };
}
