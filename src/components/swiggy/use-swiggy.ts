"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sessionMode, useSession } from "@/components/session/session-provider";
import { ApiError } from "@/lib/client/api";
import { isSwiggyAuthorizeUrl, swiggyApi, type SwiggyStatus } from "@/lib/client/swiggy-api";

export type SwiggyView =
  | { kind: "loading" }
  /** Swiggy tokens belong to a Quad account; the browser demo can't hold one. */
  | { kind: "needs-account"; demo: boolean }
  | { kind: "ready"; status: SwiggyStatus }
  | { kind: "error"; message: string };

/** What came back from Swiggy's own sign-in page, read once from ?swiggy=. */
export type SwiggyReturn = "connected" | "denied" | "error" | null;

function readReturn(): SwiggyReturn {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const value = params.get("swiggy");
  if (value !== "connected" && value !== "denied" && value !== "error") return null;
  // Drop the flag so a refresh or share doesn't repeat the message.
  params.delete("swiggy");
  const rest = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
  return value;
}

export function useSwiggy() {
  const { state } = useSession();
  const mode = sessionMode(state);
  const [status, setStatus] = useState<SwiggyStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [returned, setReturned] = useState<SwiggyReturn>(null);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the one-time return flag after mount
    setReturned(readReturn());
  }, []);

  useEffect(() => {
    if (mode !== "account") return;
    let live = true;
    swiggyApi.status().then(
      (s) => {
        if (!live) return;
        setStatus(s);
        setError(null);
      },
      (e: unknown) => {
        if (!live) return;
        setError(e instanceof ApiError && e.unavailable ? "Swiggy connection isn't available on this server." : "Couldn't check your Swiggy connection.");
      },
    );
    return () => {
      live = false;
    };
  }, [mode, attempt]);

  const connect = useCallback(async (returnTo: string) => {
    cancelled.current = false;
    setConnecting(true);
    setActionError(null);
    try {
      const { authorizeUrl } = await swiggyApi.connect({ returnTo });
      if (cancelled.current) return;
      if (!isSwiggyAuthorizeUrl(authorizeUrl)) throw new Error("unexpected authorize url");
      // Swiggy's own page handles phone and OTP; Quad never sees them.
      window.location.assign(authorizeUrl);
    } catch {
      if (!cancelled.current) setActionError("Couldn't start Swiggy sign-in. Try again.");
      setConnecting(false);
    }
  }, []);

  const cancelConnect = useCallback(() => {
    cancelled.current = true;
    setConnecting(false);
  }, []);

  const disconnect = useCallback(async () => {
    setDisconnecting(true);
    setActionError(null);
    try {
      setStatus(await swiggyApi.disconnect());
      return true;
    } catch {
      setActionError("Couldn't disconnect Swiggy. Try again.");
      return false;
    } finally {
      setDisconnecting(false);
    }
  }, []);

  /** A listing call reported an expired or missing connection. */
  const markState = useCallback((state: SwiggyStatus["state"]) => {
    setStatus((s) => (s ? { ...s, state } : s));
  }, []);

  const view: SwiggyView =
    mode === "loading"
      ? { kind: "loading" }
      : mode !== "account"
        ? { kind: "needs-account", demo: mode === "demo" }
        : error
          ? { kind: "error", message: error }
          : status
            ? { kind: "ready", status }
            : { kind: "loading" };

  return {
    view,
    returned,
    dismissReturn: () => setReturned(null),
    connecting,
    connect,
    cancelConnect,
    disconnecting,
    disconnect,
    actionError,
    retry: () => setAttempt((n) => n + 1),
    markState,
  };
}
