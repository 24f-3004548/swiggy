"use client";

import Link from "next/link";
import { useState } from "react";
import { CircleCheck, Link2, Link2Off, LoaderCircle, TriangleAlert } from "lucide-react";
import { ConfirmDialog, buttonClass } from "@/components/ops/ops-dialog";
import type { useSwiggy } from "./use-swiggy";

type Swiggy = ReturnType<typeof useSwiggy>;

/** Required at every surface that shows Swiggy data. */
export function PoweredBySwiggy({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold text-secondary ${className}`}>
      <span aria-hidden="true" className="inline-block size-2 rounded-full bg-brand" />
      Powered by Swiggy
    </span>
  );
}

function expiryText(expiresAt: string | null) {
  if (!expiresAt) return "Quad refreshes access automatically.";
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "Quad refreshes access automatically.";
  const when = date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return `Access renews automatically before ${when} IST.`;
}

const RETURN_COPY = {
  connected: { tone: "success", text: "Swiggy is connected. You can browse live listings now." },
  denied: { tone: "neutral", text: "You cancelled on Swiggy. Nothing was connected." },
  error: { tone: "error", text: "Swiggy sign-in didn't finish. Nothing was connected. Try again." },
} as const;

/**
 * Connecting Swiggy is separate from signing in to Quad. Authorization happens
 * on Swiggy's own page with phone and OTP; Quad never asks for a password.
 */
export function SwiggyConnectionCard({ swiggy, returnTo }: { swiggy: Swiggy; returnTo: string }) {
  const [confirmConnect, setConfirmConnect] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const { view } = swiggy;

  return (
    <section aria-labelledby="swiggy-connection-title" className="rounded-2xl border border-border p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="swiggy-connection-title" className="text-lg font-semibold tracking-tight">
          Swiggy connection
        </h2>
        <PoweredBySwiggy />
      </div>

      {swiggy.returned ? (
        <p
          role={swiggy.returned === "error" ? "alert" : "status"}
          className={`mt-3 rounded-xl px-4 py-3 text-[15px] ${swiggy.returned === "connected" ? "bg-elevated text-foreground" : "bg-elevated text-secondary"}`}
        >
          {RETURN_COPY[swiggy.returned].text}
        </p>
      ) : null}

      {view.kind === "loading" ? (
        <p className="mt-3 flex items-center gap-2 text-[15px] text-secondary" aria-busy="true">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Checking connection…
        </p>
      ) : view.kind === "needs-account" ? (
        <div className="mt-3 space-y-3 text-[15px] text-secondary">
          <p>
            {view.demo
              ? "You're in the browser demo. Connecting Swiggy needs a Quad account, because access is stored per account."
              : "Sign in to Quad first. Swiggy access is stored with your Quad account."}{" "}
            Demo restaurants stay simulated either way.
          </p>
          <Link href="/login?next=/discover" className={buttonClass.secondary}>
            Sign in to Quad
          </Link>
        </div>
      ) : view.kind === "error" ? (
        <div className="mt-3 space-y-3">
          <p className="text-[15px] text-secondary">{view.message}</p>
          <button type="button" onClick={swiggy.retry} className={buttonClass.secondary}>
            Try again
          </button>
        </div>
      ) : view.status.state === "connected" ? (
        <div className="mt-3 space-y-3">
          <p className="flex items-center gap-2 text-[15px] font-medium">
            <CircleCheck aria-hidden="true" className="size-4 text-success" />
            Connected for read-only browsing
          </p>
          <p className="text-sm text-secondary">{expiryText(view.status.expiresAt)} Quad can show restaurants and menus. It can&apos;t order or pay on Swiggy.</p>
          <button type="button" onClick={() => setConfirmDisconnect(true)} className={buttonClass.secondary}>
            <Link2Off aria-hidden="true" className="size-4" />
            Disconnect Swiggy
          </button>
        </div>
      ) : view.status.state === "unavailable" ? (
        <p className="mt-3 flex items-start gap-2 text-[15px] text-secondary">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {view.status.reason ?? "Swiggy connection isn't available on this deployment yet."}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-[15px] text-secondary">
            {view.status.state === "expired"
              ? "Your Swiggy session expired or was signed out. Reconnect to keep browsing live listings."
              : "Browse live Swiggy restaurants near your campus, read-only. You sign in on Swiggy's own page with your phone and OTP."}
          </p>
          {swiggy.connecting ? (
            <div className="flex flex-wrap items-center gap-3" role="status">
              <span className="flex items-center gap-2 text-[15px]">
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                Opening Swiggy sign-in…
              </span>
              <button type="button" onClick={swiggy.cancelConnect} className={buttonClass.secondary}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmConnect(true)} className={buttonClass.primary}>
              <Link2 aria-hidden="true" className="size-4" />
              {view.status.state === "expired" ? "Reconnect Swiggy" : "Connect Swiggy"}
            </button>
          )}
        </div>
      )}

      {swiggy.actionError ? (
        <p role="alert" className="mt-3 text-[15px] text-error">
          {swiggy.actionError}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmConnect}
        title="Continue to Swiggy?"
        description={
          <>
            You&apos;ll sign in on Swiggy&apos;s page with your phone and OTP, then come back here. Quad never sees your
            OTP. This connection is read-only: Quad can show restaurants and menus near your campus but can&apos;t
            order or pay. You can disconnect any time.
          </>
        }
        confirmLabel="Continue to Swiggy"
        onCancel={() => setConfirmConnect(false)}
        onConfirm={() => {
          setConfirmConnect(false);
          void swiggy.connect(returnTo);
        }}
      />
      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect Swiggy?"
        description="Quad will stop showing live Swiggy listings and forget its access. Your Quad account, demo data and orders aren't affected."
        confirmLabel="Disconnect"
        tone="danger"
        busy={swiggy.disconnecting}
        onCancel={() => setConfirmDisconnect(false)}
        onConfirm={async () => {
          if (await swiggy.disconnect()) setConfirmDisconnect(false);
        }}
      />
    </section>
  );
}

/** Compact status for headers and the entry page. */
export function SwiggyStatusChip({ swiggy }: { swiggy: Swiggy }) {
  const { view } = swiggy;
  const text =
    view.kind === "ready"
      ? { connected: "Swiggy connected", disconnected: "Swiggy not connected", expired: "Swiggy session expired", unavailable: "Swiggy unavailable" }[view.status.state]
      : view.kind === "needs-account"
        ? "Swiggy: needs a Quad account"
        : view.kind === "error"
          ? "Swiggy status unknown"
          : "Checking Swiggy…";
  const connected = view.kind === "ready" && view.status.state === "connected";
  return (
    <Link
      href="/discover"
      className="inline-flex h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium transition-colors hover:bg-elevated"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${connected ? "bg-success" : "bg-border-strong"}`} />
      {text}
    </Link>
  );
}
