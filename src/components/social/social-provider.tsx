"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useSession } from "@/components/session/session-provider";
import { usePreferences } from "@/components/use-preferences";
import { useScopedState } from "@/components/use-scoped-state";
import { ApiError } from "@/lib/client/api";
import {
  createDemoSocialAdapter,
  createHttpSocialAdapter,
  newRequestId,
  withDemoFallback,
  type SocialAdapter,
} from "@/lib/client/social-api";
import type { SocialSettings } from "@/lib/client/social-types";

export type SocialMode = "loading" | "error" | "demo" | "account" | "signed-out";

export type SettingsState =
  | { status: "loading" }
  | { status: "signed-out" }
  /** 403 social_disabled: the campus hasn't turned social discovery on. */
  | { status: "campus-off" }
  | { status: "error"; message: string }
  | { status: "ready"; settings: SocialSettings };

type Result = { ok: true } | { ok: false; message: string };

export function isSocialDisabled(error: unknown) {
  return error instanceof ApiError && error.status === 403 && error.code === "social_disabled";
}

export function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError && error.code !== "network" ? error.message : fallback;
}

/**
 * The social adapter for the current mode, account and hub. Account mode uses
 * Worker B's routes and switches to the labelled demo store when a route is
 * unavailable. Scope changes (account switch, hub switch) build a new adapter.
 */
export function useSocialAdapter() {
  const { mode, accountId, state } = usePreferences();
  const { state: session } = useSession();
  const hubId = state.status === "ready" ? state.preferences.hubId : null;
  const role = session.status === "ready" ? (session.session.role ?? null) : null;
  const roles = session.status === "ready" ? (session.session.roles ?? []) : [];
  const rolesKey = roles.join(",");
  /** Moderators and admins may review reports. The server checks campus scope too. */
  const canModerate =
    role === "moderator" || role === "admin" || roles.includes("moderator") || roles.includes("admin");
  const owner = mode === "account" ? `account:${accountId ?? "unknown"}` : "demo";
  const scope = mode === "demo" || mode === "account" ? `${owner}:${hubId ?? "none"}` : "";
  const [fellBack, setFellBack] = useScopedState<boolean>(scope, false);

  const adapter = useMemo<SocialAdapter | null>(() => {
    if (mode === "demo") return createDemoSocialAdapter("demo", hubId);
    if (mode === "account") {
      return withDemoFallback(createHttpSocialAdapter(hubId), createDemoSocialAdapter(owner, hubId), () => setFellBack(true));
    }
    return null;
  }, [mode, owner, hubId, setFellBack]);

  const simulated = mode === "demo" || fellBack;
  return useMemo(
    () => ({
      adapter,
      mode: mode as SocialMode,
      role,
      canModerate,
      hubId,
      scope,
      /** Fixture data is on screen: demo mode, or account mode without the routes. */
      simulated,
    }),
    // rolesKey stands in for the roles array, which is a new object per session read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adapter, mode, role, canModerate, rolesKey, hubId, scope, simulated],
  );
}

type SocialValue = ReturnType<typeof useSocialAdapter> & {
  settings: SettingsState;
  reloadSettings: () => void;
  saveSettings: (changes: Partial<Omit<SocialSettings, "version">>) => Promise<Result>;
};

const SocialContext = createContext<SocialValue | null>(null);

export function useSocial() {
  const context = use(SocialContext);
  if (!context) throw new Error("useSocial must be used inside SocialProvider");
  return context;
}

const LOADING: SettingsState = { status: "loading" };

/**
 * Loads safety settings once per scope. Discovery screens render nothing until
 * they're ready. Moderation skips settings and only shares the adapter.
 */
export function SocialProvider({ children, loadSettings = true }: { children: ReactNode; loadSettings?: boolean }) {
  const base = useSocialAdapter();
  const { adapter, mode, scope } = base;
  const [settings, setSettings] = useScopedState<SettingsState>(scope, LOADING);
  const [attempt, setAttempt] = useScopedState<number>(scope, 0);
  const pending = useRef<{ requestId: string; key: string } | null>(null);

  useEffect(() => {
    if (!adapter || !loadSettings) return;
    let cancelled = false;
    adapter.getSettings().then(
      (next) => !cancelled && setSettings({ status: "ready", settings: next }),
      (error: unknown) => {
        if (cancelled) return;
        if (isSocialDisabled(error)) setSettings({ status: "campus-off" });
        else if (error instanceof ApiError && error.status === 401) setSettings({ status: "signed-out" });
        else setSettings({ status: "error", message: errorText(error, "Couldn't load your safety settings.") });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [adapter, attempt, loadSettings, setSettings]);

  const reloadSettings = useCallback(() => {
    setSettings(LOADING);
    setAttempt((n) => n + 1);
  }, [setAttempt, setSettings]);

  const saveSettings = useCallback(
    async (changes: Partial<Omit<SocialSettings, "version">>): Promise<Result> => {
      if (!adapter || settings.status !== "ready") return { ok: false, message: "Settings aren't loaded yet." };
      const previous = settings.settings;
      // Reuse the requestId when the same change is retried.
      const key = JSON.stringify(changes);
      const requestId = pending.current?.key === key ? pending.current.requestId : newRequestId();
      pending.current = { requestId, key };
      setSettings({ status: "ready", settings: { ...previous, ...changes } });
      try {
        const saved = await adapter.patchSettings({ ...changes, version: previous.version, requestId });
        pending.current = null;
        setSettings({ status: "ready", settings: saved });
        return { ok: true };
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          pending.current = null;
          try {
            setSettings({ status: "ready", settings: await adapter.getSettings() });
          } catch {
            setSettings({ status: "ready", settings: previous });
          }
          return { ok: false, message: "Your settings changed elsewhere. We loaded the latest; check and try again." };
        }
        if (isSocialDisabled(error)) {
          setSettings({ status: "campus-off" });
          return { ok: false, message: "Social features aren't available at your campus." };
        }
        setSettings({ status: "ready", settings: previous });
        return { ok: false, message: "Couldn't save. Try again." };
      }
    },
    [adapter, settings, setSettings],
  );

  const effective = useMemo<SettingsState>(
    () =>
      mode === "signed-out"
        ? { status: "signed-out" }
        : mode === "error"
          ? { status: "error", message: "Couldn't load your session." }
          : settings,
    [mode, settings],
  );

  const value = useMemo<SocialValue>(
    () => ({ ...base, settings: effective, reloadSettings, saveSettings }),
    [base, effective, reloadSettings, saveSettings],
  );
  return <SocialContext value={value}>{children}</SocialContext>;
}
