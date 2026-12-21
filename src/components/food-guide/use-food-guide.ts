"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/client/api";
import {
  GUIDE_QUERY_MAX_LENGTH,
  type GuideAction,
  type GuideIntent,
  type GuideRequest,
  type GuideResponse,
} from "@/lib/client/guide-types";
import { newRequestId } from "@/lib/client/pools";

export type Turn = {
  id: string;
  query: string;
  /** Filters this turn refined; kept so a retry asks exactly the same thing. */
  previous: GuideIntent | null;
  status: "loading" | "error" | "done";
  response?: GuideResponse;
  error?: string;
};

const MAX_RECENTS = 6;
const MAX_TURNS = 12;

export function recentsKey(scope: string) {
  return `quad:guide-recent:${scope}`;
}
const sessionKey = (scope: string, hubId: string) => `quad:guide-session:${scope}:${hubId}`;
export const guideDraftKey = (scope: string, hubId: string) => `quad:guide-draft:${scope}:${hubId}`;

function readJson<T>(storage: () => Storage, key: string, fallback: T): T {
  try {
    const raw = storage().getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(storage: () => Storage, key: string, value: unknown) {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {
    // Storage is a convenience here; the conversation still works without it.
  }
}

const local = () => window.localStorage;
const session = () => window.sessionStorage;

/**
 * One Food Guide conversation for this mode and hub. Each question refines the
 * filters from the last answer; a newer question cancels an obsolete one.
 */
export function useFoodGuide(
  mode: "demo" | "account",
  hubId: string,
  storageScope: string,
  /** Demo mode only: the browser's simulated pools and cart, sent as estimate hints. */
  demoContext: () => GuideRequest["demo"],
) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  // Restore after mount so server and first client render match.
  useEffect(() => {
    const restored = readJson<Turn[]>(session, sessionKey(storageScope, hubId), []).filter((t) => t.status === "done");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from browser storage
    setTurns(restored);
    setRecents(readJson<string[]>(local, recentsKey(storageScope), []));
    setHydrated(true);
    return () => controllerRef.current?.abort();
  }, [storageScope, hubId]);

  useEffect(() => {
    if (hydrated) writeJson(session, sessionKey(storageScope, hubId), turns.filter((t) => t.status === "done"));
  }, [turns, hydrated, storageScope, hubId]);

  const intent = [...turns].reverse().find((t) => t.status === "done")?.response?.intent ?? null;

  const run = useCallback(
    async (id: string, query: string, previous: GuideIntent | null) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      try {
        const response = await api.askFoodGuide(
          { hubId, query, previous, requestId: newRequestId(), ...(mode === "demo" ? { demo: demoContext() } : {}) },
          controller.signal,
        );
        setTurns((current) => current.map((t) => (t.id === id ? { ...t, status: "done", response } : t)));
        setRecents((current) => {
          const next = [query, ...current.filter((q) => q.toLowerCase() !== query.toLowerCase())].slice(0, MAX_RECENTS);
          writeJson(local, recentsKey(storageScope), next);
          return next;
        });
      } catch (error) {
        if (error instanceof ApiError && error.code === "aborted") {
          // Superseded by a newer question.
          setTurns((current) => current.filter((t) => t.id !== id));
          return;
        }
        const message =
          error instanceof ApiError && error.status === 0
            ? "Food Guide couldn't reach Quad. Check your connection and try again."
            : error instanceof ApiError && error.status === 429
              ? "Too many searches at once. Wait a moment and try again."
              : error instanceof ApiError && error.status >= 500
                ? "Food Guide couldn't reach live restaurant data. Try again."
                : error instanceof ApiError
                  ? error.message
                  : "Food Guide couldn't answer. Try again.";
        setTurns((current) => current.map((t) => (t.id === id ? { ...t, status: "error", error: message } : t)));
      } finally {
        if (controllerRef.current === controller) controllerRef.current = null;
      }
    },
    [hubId, mode, storageScope, demoContext],
  );

  const ask = useCallback(
    (raw: string) => {
      const query = raw.trim().slice(0, GUIDE_QUERY_MAX_LENGTH);
      if (!query) return false;
      const id = newRequestId();
      // Drop any in-flight or failed turn: the new question replaces it.
      setTurns((current) => [
        ...current.filter((t) => t.status === "done").slice(-(MAX_TURNS - 1)),
        { id, query, previous: intent, status: "loading" },
      ]);
      void run(id, query, intent);
      return true;
    },
    [intent, run],
  );

  const retry = useCallback(
    (id: string) => {
      const turn = turns.find((t) => t.id === id);
      if (!turn) return;
      setTurns((current) => current.map((t) => (t.id === id ? { ...t, status: "loading", error: undefined } : t)));
      void run(id, turn.query, turn.previous);
    },
    [turns, run],
  );

  const clear = useCallback(() => {
    controllerRef.current?.abort();
    setTurns([]);
  }, []);

  const clearRecents = useCallback(() => {
    setRecents([]);
    try {
      window.localStorage.removeItem(recentsKey(storageScope));
    } catch {
      // Ignore.
    }
  }, [storageScope]);

  const track = useCallback((queryId: string, action: GuideAction, itemId: string | null) => {
    // Best effort: metrics never block or fail an action.
    void api.sendGuideEvent({ queryId, action, itemId }).catch(() => {});
  }, []);

  return { turns, intent, recents, hydrated, ask, retry, clear, clearRecents, track };
}
