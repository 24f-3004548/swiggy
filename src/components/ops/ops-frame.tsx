"use client";

import type { ReactNode } from "react";
import { DemoBadge } from "@/components/demo-badge";
import { StatePanel } from "@/components/ui/state-panel";
import { ApiError } from "@/lib/client/api";
import { ROLE_LABELS, type OpsRole } from "@/lib/client/ops-types";
import { useOps, type OpsContext } from "./use-ops";

type Ready = Extract<OpsContext, { status: "ready" }>;

type Props = {
  area: string;
  defaultRole: OpsRole;
  /** Roles offered by the demo switcher, the intended role first. */
  demoRoles: OpsRole[];
  /** Roles the server accepts here. In account mode a session without one sees an access panel; the server still decides. */
  allowedRoles: OpsRole[];
  title: string;
  description: ReactNode;
  /** Sign-in return path. */
  path: string;
  nav?: ReactNode;
  children: (ops: Ready) => ReactNode;
};

/** Shared page frame for operations tools: heading, simulation labels, demo role and access states. */
export function OpsFrame({ area, defaultRole, demoRoles, allowedRoles, title, description, path, nav, children }: Props) {
  const ops = useOps(area, defaultRole);
  // A courtesy check so operators see why; the server (or demo store) still enforces every call.
  const lacksRole = ops.status === "ready" && !ops.roles.some((r) => allowedRoles.includes(r));
  return (
    <div>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
            {ops.status === "ready" && ops.simulated ? <DemoBadge /> : null}
          </div>
          <div className="mt-1.5 max-w-2xl text-[15px] text-secondary">{description}</div>
        </div>
        {ops.status === "ready" && ops.demo ? (
          <DemoRoleSwitcher role={ops.demoRole} roles={demoRoles} onChange={ops.setDemoRole} />
        ) : ops.status === "loading" ? (
          // Reserve the switcher's box until we know the mode, so the page doesn't jump (CLS).
          <div aria-hidden="true" inert className="invisible w-full sm:w-auto">
            <DemoRoleSwitcher role={defaultRole} roles={demoRoles} onChange={() => {}} />
          </div>
        ) : null}
      </header>
      {nav}
      <div className="mt-6">
        {ops.status === "loading" ? (
          <div aria-busy="true" aria-label="Loading" className="h-40 rounded-2xl bg-surface motion-safe:animate-pulse" />
        ) : ops.status === "session-error" ? (
          <StatePanel tone="error" title="Couldn't load your session" body={ops.message} action={{ label: "Try again", onClick: ops.retry }} />
        ) : ops.status === "signed-out" ? (
          <AccessPanel status={401} path={path} />
        ) : lacksRole ? (
          <AccessPanel status={403} path={path} />
        ) : (
          <div key={ops.key}>{children(ops)}</div>
        )}
      </div>
    </div>
  );
}

function DemoRoleSwitcher({
  role,
  roles,
  onChange,
}: {
  role: OpsRole;
  roles: OpsRole[];
  onChange: (role: OpsRole) => void;
}) {
  return (
    <div className="w-full rounded-xl border border-dashed border-border-strong p-3 sm:w-auto">
      <label htmlFor="demo-role" className="block text-sm font-medium">
        Demo role
      </label>
      <select
        id="demo-role"
        value={role}
        onChange={(e) => onChange(e.target.value as OpsRole)}
        className="mt-1 h-11 w-full rounded-lg border border-border-strong bg-background px-3 text-[15px] sm:w-56"
      >
        {roles.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </select>
      <p className="mt-1 max-w-56 text-xs text-secondary">
        Simulated only. Real access comes from your account.
      </p>
    </div>
  );
}

/** Explains a 401 or 403 with a safe way forward. Never the only guard: the server decides. */
export function AccessPanel({ status, path, message }: { status: 401 | 403; path: string; message?: string }) {
  if (status === 401) {
    return (
      <StatePanel
        title="Sign in to use operations tools"
        body="These tools are for campus operators. Sign in with an account that has access."
        action={{ label: "Sign in", href: `/login?next=${encodeURIComponent(path)}` }}
        secondary={{ label: "Back to home", href: "/" }}
      />
    );
  }
  return (
    <StatePanel
      title="You don't have access to this tool"
      body={message ?? "Your role or campus doesn't include this tool. Ask a campus admin if you need access."}
      action={{ label: "Back to home", href: "/" }}
    />
  );
}

/** Maps a failed load to an access panel or an error with retry. */
export function LoadFailure({ error, path, onRetry, what }: { error: unknown; path: string; onRetry: () => void; what: string }) {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
    return <AccessPanel status={error.status} path={path} message={error.status === 403 ? error.message : undefined} />;
  }
  return (
    <StatePanel
      tone="error"
      title={`Couldn't load ${what}`}
      body={error instanceof ApiError ? error.message : "Something went wrong. Try again."}
      action={{ label: "Try again", onClick: onRetry }}
    />
  );
}

/** Safe copy for a failed mutation. */
export function mutationMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session ended. Sign in again to save.";
    if (error.status === 403) return "Your role can't make this change.";
    if (error.status === 409 && error.code === "stale_version") return "This changed since you opened it. Review the latest.";
    if (error.status === 429) return "Too many changes at once. Wait a moment and try again.";
    if (error.status === 0) return "You're offline. Reconnect and try again.";
    return error.message;
  }
  return "Couldn't save. Try again.";
}

export function isStale(error: unknown) {
  return error instanceof ApiError && error.status === 409 && error.code === "stale_version";
}
