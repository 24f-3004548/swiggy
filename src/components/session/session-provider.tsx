"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { demoTab } from "@/lib/client/demo-mode";
import { ApiError, api, SESSION_INVALID_EVENT } from "@/lib/client/api";
import type { Session } from "@/lib/client/types";
import type { Preferences } from "@/lib/demo/preferences";
import { closeAllInvalidation } from "@/lib/realtime/client";

const DEMO_SESSION: Session = { mode: "demo", signedIn: false, preferences: null };
const SESSION_CHANNEL = "quad-session-change";

function notifyOtherTabs() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  channel.postMessage("refresh");
  channel.close();
}

export type SessionState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      session: Session;
      /** False when the API is missing or unconfigured and the app fell back to local demo. */
      apiAvailable: boolean;
    };

type Result = { ok: true } | { ok: false; message: string };

type SessionContextValue = {
  state: SessionState;
  retry: () => void;
  signIn: (email: string, password: string) => Promise<Result>;
  signOut: () => Promise<Result>;
  /** Stores account preferences server-side. Only valid while signed in. */
  saveAccountPreferences: (preferences: Preferences) => Promise<Result>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (demoTab() ? Promise.resolve(DEMO_SESSION) : api.getSession()).then(
      (session) => {
        if (!cancelled) setState({ status: "ready", session, apiAvailable: true });
      },
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.unavailable) {
          // No session service (no credentials, local dev): the labeled local demo still works.
          setState({ status: "ready", session: DEMO_SESSION, apiAvailable: false });
        } else {
          setState({
            status: "error",
            message: error instanceof ApiError ? error.message : "Couldn't load your session.",
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(SESSION_CHANNEL);
    const refresh = (hideCurrentSession: boolean) => {
      if (hideCurrentSession) setState({ status: "loading" });
      setAttempt((n) => n + 1);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data === "refresh") refresh(true);
    };
    const onFocus = () => refresh(false);
    const onInvalid = () => {
      notifyOtherTabs();
      refresh(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh(true);
    };
    channel?.addEventListener("message", onMessage);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(SESSION_INVALID_EVENT, onInvalid);
    return () => {
      channel?.removeEventListener("message", onMessage);
      channel?.close();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(SESSION_INVALID_EVENT, onInvalid);
    };
  }, []);

  // Realtime channels belong to one account. Close them on sign-out, expiry or a switch in another tab.
  const userId = state.status === "ready" && state.session.signedIn ? (state.session.userId ?? null) : null;
  const lastUserId = useRef<string | null>(null);
  useEffect(() => {
    if (lastUserId.current !== null && lastUserId.current !== userId) closeAllInvalidation();
    lastUserId.current = userId;
  }, [userId]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<Result> => {
    try {
      const session = await api.signIn(email, password);
      if (!session.signedIn) return { ok: false, message: "Couldn't sign you in. Try again." };
      setState({ status: "ready", session, apiAvailable: true });
      notifyOtherTabs();
      return { ok: true };
    } catch (error) {
      if (error instanceof ApiError && error.unavailable) {
        return { ok: false, message: "Account sign-in isn't available right now." };
      }
      if (error instanceof ApiError && (error.status === 400 || error.status === 401)) {
        return { ok: false, message: "That email and password don't match a test account." };
      }
      return { ok: false, message: error instanceof ApiError ? error.message : "Couldn't sign you in. Try again." };
    }
  }, []);

  const signOut = useCallback(async (): Promise<Result> => {
    try {
      const session = await api.signOut();
      setState({ status: "ready", session, apiAvailable: true });
      notifyOtherTabs();
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof ApiError ? error.message : "Couldn't sign out. Try again." };
    }
  }, []);

  const saveAccountPreferences = useCallback(async (preferences: Preferences): Promise<Result> => {
    try {
      const saved = await api.putPreferences(preferences);
      setState((current) =>
        current.status === "ready" && current.session.signedIn
          ? { ...current, session: { ...current.session, preferences: saved } }
          : current,
      );
      return { ok: true };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return { ok: false, message: "Your session ended. Sign in again to save." };
      }
      return { ok: false, message: "Couldn't save. Try again." };
    }
  }, []);

  const value = useMemo(
    () => ({ state, retry, signIn, signOut, saveAccountPreferences }),
    [state, retry, signIn, signOut, saveAccountPreferences],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession() {
  const context = use(SessionContext);
  if (!context) throw new Error("useSession must be used inside SessionProvider");
  return context;
}

/** "account" only while signed in; signed-out visitors use the local demo when it's offered. */
export function sessionMode(state: SessionState): "loading" | "error" | "demo" | "account" | "signed-out" {
  if (state.status !== "ready") return state.status;
  if (state.session.signedIn) return "account";
  return state.session.mode === "demo" ? "demo" : "signed-out";
}
