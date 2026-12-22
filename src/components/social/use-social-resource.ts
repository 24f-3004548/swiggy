"use client";

import { useCallback, useEffect, useRef } from "react";
import { useScopedState } from "@/components/use-scoped-state";
import { ApiError } from "@/lib/client/api";
import type { SocialAdapter } from "@/lib/client/social-api";
import { errorText } from "./social-provider";

export type Resource<T> =
  | { status: "loading" }
  /** `code` is the HTTP status (0 for network); `errorCode` the API's error code. */
  | { status: "error"; message: string; code: number; errorCode: string }
  | { status: "ready"; data: T; stale: boolean };

const LOADING = { status: "loading" } as const;

/**
 * One read per scope and key. A failed refresh keeps the last data and marks
 * it stale; responses for a previous scope are ignored.
 */
export function useSocialResource<T>(
  adapter: SocialAdapter | null,
  scope: string,
  key: string,
  fetcher: (adapter: SocialAdapter) => Promise<T>,
  enabled = true,
) {
  const [state, setState] = useScopedState<Resource<T>>(`${scope}|${key}`, LOADING);
  const [attempt, setAttempt] = useScopedState<number>(`${scope}|${key}`, 0);
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    if (!adapter || !enabled) return;
    let cancelled = false;
    fetcherRef.current(adapter).then(
      (data) => !cancelled && setState({ status: "ready", data, stale: false }),
      (error: unknown) => {
        if (cancelled) return;
        setState((current) =>
          current.status === "ready"
            ? { ...current, stale: true }
            : {
                status: "error",
                code: error instanceof ApiError ? error.status : 0,
                errorCode: error instanceof ApiError ? error.code : "unknown",
                message: errorText(error, "Something went wrong. Try again."),
              },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [adapter, enabled, attempt, setState]);

  const reload = useCallback(() => {
    setState((current) => (current.status === "ready" ? current : LOADING));
    setAttempt((n) => n + 1);
  }, [setAttempt, setState]);

  const set = useCallback((data: T) => setState({ status: "ready", data, stale: false }), [setState]);

  return { state, reload, set };
}
