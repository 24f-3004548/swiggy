"use client";

import { useCallback } from "react";
import { Moon, Sun } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { useTheme } from "@/components/use-theme";
import type { ThemeChoice } from "@/lib/client/theme";
import type { Preferences } from "@/lib/demo/preferences";

/**
 * Saves a theme or language change to the signed-in account, best effort.
 * The browser keeps its own copy, so a failed sync never undoes the change.
 */
export function useAccountPreferenceSync() {
  const { state, saveAccountPreferences } = useSession();
  return useCallback(
    (patch: Pick<Preferences, "theme" | "language">) => {
      if (state.status !== "ready" || !state.session.signedIn) return;
      const preferences = state.session.preferences;
      if (!preferences) return;
      void saveAccountPreferences({ ...preferences, ...patch }).catch(() => undefined);
    },
    [state, saveAccountPreferences],
  );
}

/** useTheme plus the account sync. */
export function useAppearance() {
  const theme = useTheme();
  const sync = useAccountPreferenceSync();
  const choose = useCallback(
    (choice: ThemeChoice) => {
      theme.setTheme(choice);
      sync({ theme: choice });
    },
    [theme, sync],
  );
  const toggle = useCallback(() => choose(theme.resolved === "dark" ? "light" : "dark"), [choose, theme.resolved]);
  return { ...theme, choose, toggle };
}

/** Moon in the light theme, sun in the dark theme. Toggles without opening anything. */
export function ThemeToggleButton({ className = "" }: { className?: string }) {
  const { resolved, toggle } = useAppearance();
  const next = resolved === "dark" ? "light" : "dark";
  const Icon = resolved === "dark" ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={toggle}
      // Before hydration the theme is unknown; keep the slot without guessing.
      disabled={resolved === null}
      aria-label={resolved === null ? "Switch theme" : `Switch to ${next} theme`}
      className={`flex size-11 shrink-0 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-background hover:text-foreground active:bg-background dark:hover:bg-surface ${className}`}
    >
      {resolved === null ? (
        <span aria-hidden="true" className="size-[18px]" />
      ) : (
        <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.9} />
      )}
    </button>
  );
}
