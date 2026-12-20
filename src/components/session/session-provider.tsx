"use client";

import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, api } from "@/lib/client/api";
import type { Session } from "@/lib/client/types";
import type { Preferences } from "@/lib/demo/preferences";

const DEMO_SESSION: Session = { mode: "demo", signedIn: false, preferences: null };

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
    api.getSession().then(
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

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<Result> => {
    try {
      const session = await api.signIn(email, password);
      if (!session.signedIn) return { ok: false, message: "Couldn't sign you in. Try again." };
      setState({ status: "ready", session, apiAvailable: true });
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
