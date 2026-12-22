"use client";

import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { sessionMode, useSession } from "@/components/session/session-provider";
import { createDemoOpsAdapter, createFallbackOpsAdapter, type OpsAdapter } from "@/lib/client/ops-api";
import type { OpsRole, OpsScope } from "@/lib/client/ops-types";

const ROLE_KEY = "quad:ops-demo-role:";
const ROLE_EVENT = "quad:ops-demo-role-change";
const ROLES: OpsRole[] = ["admin", "ambassador", "staff", "vendor", "moderator", "student"];

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(ROLE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(ROLE_EVENT, onChange);
  };
}

function readRole(area: string): string | null {
  try {
    return window.localStorage.getItem(ROLE_KEY + area);
  } catch {
    return null;
  }
}

/** The simulated role for one operations area. Only used by the demo adapter. */
function useDemoRole(area: string, fallback: OpsRole) {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRole(area),
    () => null,
  );
  const role = raw && (ROLES as string[]).includes(raw) ? (raw as OpsRole) : fallback;
  const setRole = useCallback(
    (next: OpsRole) => {
      try {
        window.localStorage.setItem(ROLE_KEY + area, next);
      } catch {
        // Storage blocked: the switch lasts until reload.
      }
      window.dispatchEvent(new Event(ROLE_EVENT));
    },
    [area],
  );
  return [role, setRole] as const;
}

export type OpsContext =
  | { status: "loading" }
  | { status: "session-error"; message: string; retry: () => void }
  | { status: "signed-out" }
  | {
      status: "ready";
      adapter: OpsAdapter;
      /** True for the browser demo or when account mode fell back to the simulation. */
      simulated: boolean;
      /** Browser demo mode (not a fallback). */
      demo: boolean;
      /** Demo mode only; account mode uses the session's roles. */
      demoRole: OpsRole;
      setDemoRole: (role: OpsRole) => void;
      /** The caller's roles: the demo role, or Session.roles in account mode. */
      roles: OpsRole[];
      /** Account scope from the session; null in demo mode. */
      scope: OpsScope | null;
      /** Changes when the data source changes, so views refetch. */
      key: string;
    };

/**
 * Resolves the operations adapter for an area ("admin", "staff", ...).
 * Demo mode uses the labelled simulation with a demo role. Account mode calls
 * the server with the session's roles and scope and relies on its 401/403; it
 * falls back to the simulation (still with the session's roles) only on 503
 * accounts_unavailable or a missing route.
 */
export function useOps(area: string, defaultRole: OpsRole): OpsContext {
  const { state, retry } = useSession();
  const mode = sessionMode(state);
  const userId = state.status === "ready" ? (state.session.userId ?? "account") : null;
  const [demoRole, setDemoRole] = useDemoRole(area, defaultRole);
  const [fellBackFor, setFellBackFor] = useState<string | null>(null);
  const accountScope = mode === "account" ? `sim:${userId}` : null;
  const fellBack = accountScope !== null && fellBackFor === accountScope;
  const session = state.status === "ready" ? state.session : null;
  const sessionRoles = session?.roles?.length ? session.roles : session?.role ? [session.role] : [];
  const roleKey = sessionRoles.join(",");

  const adapter = useMemo(() => {
    if (mode === "demo") return createDemoOpsAdapter({ scope: "demo", roles: () => [demoRole] });
    if (mode === "account" && accountScope) {
      const held = roleKey ? (roleKey.split(",") as OpsRole[]) : [];
      const demo = createDemoOpsAdapter({ scope: accountScope, roles: () => held });
      return createFallbackOpsAdapter(demo, () => setFellBackFor(accountScope), fellBack);
    }
    return null;
  }, [mode, accountScope, demoRole, roleKey, fellBack]);

  if (mode === "loading") return { status: "loading" };
  if (mode === "error") {
    return { status: "session-error", message: state.status === "error" ? state.message : "Couldn't load your session.", retry };
  }
  if (mode === "signed-out" || !adapter) return { status: "signed-out" };
  const simulated = mode === "demo" || fellBack;
  return {
    status: "ready",
    adapter,
    simulated,
    demo: mode === "demo",
    demoRole,
    setDemoRole,
    roles: mode === "demo" ? [demoRole] : sessionRoles,
    scope: mode === "demo" ? null : (session?.scope ?? null),
    key: mode === "demo" ? `demo:${demoRole}` : `account:${accountScope}:${roleKey}:${fellBack ? "sim" : "live"}`,
  };
}

/**
 * Request IDs reused when the same change is retried and dropped once it
 * succeeds, so a retry or double tap never applies a change twice.
 */
export function useRequestIds() {
  const ids = useRef(new Map<string, string>());
  const idFor = useCallback((key: string) => {
    let id = ids.current.get(key);
    if (!id) {
      id = crypto.randomUUID();
      ids.current.set(key, id);
    }
    return id;
  }, []);
  const done = useCallback((key: string) => {
    ids.current.delete(key);
  }, []);
  return { idFor, done };
}
