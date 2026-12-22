"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Load<T> =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; data: T; stale: boolean; refreshing: boolean };

/**
 * Loads data for a key. Obsolete responses are ignored; a failed refresh keeps
 * the last-known data and marks it stale. `set` applies authoritative results
 * returned by mutations without refetching. Changing `token` refetches in
 * place, keeping current data visible.
 */
export function useLoad<T>(key: string, fetcher: () => Promise<T>, token: unknown = 0) {
  const [state, setState] = useState<{ key: string; load: Load<T> }>({ key, load: { status: "loading" } });
  const [attempt, setAttempt] = useState(0);
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mark the refresh before fetching
    setState((prev) =>
      prev.key === key && prev.load.status === "ready"
        ? { key, load: { ...prev.load, refreshing: true } }
        : { key, load: { status: "loading" } },
    );
    fetcherRef.current().then(
      (data) => !cancelled && setState({ key, load: { status: "ready", data, stale: false, refreshing: false } }),
      (error: unknown) =>
        !cancelled &&
        setState((prev) =>
          prev.key === key && prev.load.status === "ready"
            ? { key, load: { ...prev.load, stale: true, refreshing: false } }
            : { key, load: { status: "error", error } },
        ),
    );
    return () => {
      cancelled = true;
    };
  }, [key, attempt, token]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const set = useCallback(
    (update: (data: T) => T) =>
      setState((prev) =>
        prev.key === key && prev.load.status === "ready" ? { key, load: { ...prev.load, data: update(prev.load.data) } } : prev,
      ),
    [key],
  );
  const load: Load<T> = state.key === key ? state.load : { status: "loading" };
  return { load, reload, set };
}
