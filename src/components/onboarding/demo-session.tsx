"use client";

import { useId, useRef, useState } from "react";
import { ArrowRight, LogOut, RotateCcw } from "lucide-react";
import { findHub } from "@/lib/demo/fixture";
import { PREFERENCES_STORAGE_KEY, serializePreferences } from "@/lib/demo/preferences";
import {
  DEMO_STORAGE_PREFIX,
  PRESERVED_ON_RESET,
  TISS_QUICK_DEMO,
  TISS_SCENARIO_VERSION,
  buildTissDemoScenario,
} from "@/lib/demo/tiss-scenario";

/**
 * Browser demo controls: Quick Demo, reset and exit. Demo data lives only in
 * this browser's storage under "quad:demo-*" and is never copied into, or read
 * from, a Quad account. Nothing here calls the account API.
 */

// Mirrors src/lib/client/demo-mode.ts; the session provider reads this flag.
const DEMO_TAB_KEY = "quad:demo-tab";
/** The coherent TISS scenario, built once per start or reset. */
export const DEMO_SCENARIO_KEY = `${DEMO_STORAGE_PREFIX}scenario`;
const OTHER_DEMO_PREFIXES = ["quad:ops-demo"];
/** Food Guide history and drafts kept for the demo visitor (scope "demo"). */
const DEMO_GUIDE_KEYS = [/^quad:guide-recent:demo$/, /^quad:guide-session:demo:/, /^quad:guide-draft:demo:/];

const PRESERVED = new Set<string>(PRESERVED_ON_RESET);

function storages(): Storage[] {
  const list: Storage[] = [];
  try {
    list.push(window.localStorage);
  } catch {
    // Blocked storage.
  }
  try {
    list.push(window.sessionStorage);
  } catch {
    // Blocked storage.
  }
  return list;
}

function keysOf(storage: Storage, match: (key: string) => boolean): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key && match(key)) keys.push(key);
  }
  return keys;
}

/** Demo records: quad:demo-*, the demo ops role, demo Food Guide history. Never quad:theme, language or avatar. */
function isDemoKey(key: string): boolean {
  if (PRESERVED.has(key)) return false;
  return (
    key.startsWith(DEMO_STORAGE_PREFIX) ||
    OTHER_DEMO_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
    DEMO_GUIDE_KEYS.some((pattern) => pattern.test(key))
  );
}

function writeQuickDemoState(now: Date, rebuildScenario: boolean) {
  const target = findHub(TISS_QUICK_DEMO.campusId, TISS_QUICK_DEMO.hubId)
    ? { campusId: TISS_QUICK_DEMO.campusId, hubId: TISS_QUICK_DEMO.hubId }
    : { campusId: "quad-demo-campus", hubId: "gate-2" };
  const local = window.localStorage;
  local.setItem(
    PREFERENCES_STORAGE_KEY,
    serializePreferences({ ...target, dietary: TISS_QUICK_DEMO.dietary, budgetPaise: TISS_QUICK_DEMO.budgetPaise }),
  );
  if (rebuildScenario || !hasCurrentScenario()) {
    local.setItem(DEMO_SCENARIO_KEY, JSON.stringify(buildTissDemoScenario(now)));
  }
  // Language follows the viewer's own choice when they made one. Theme is never touched.
  if (local.getItem("quad:language") === null) local.setItem("quad:language", TISS_QUICK_DEMO.language);
}

function hasCurrentScenario(): boolean {
  try {
    const raw = JSON.parse(window.localStorage.getItem(DEMO_SCENARIO_KEY) ?? "null") as { version?: number } | null;
    return raw?.version === TISS_SCENARIO_VERSION;
  } catch {
    return false;
  }
}

/**
 * Opens a populated TISS demo at Main Campus · Main Gate with a ₹150 budget,
 * with no questions. Works without the account API: the tab flag makes the
 * session provider skip /api/session. Throws when the browser blocks storage.
 */
export function startQuickDemo(destination = "/") {
  sessionStorage.setItem(DEMO_TAB_KEY, "1");
  try {
    writeQuickDemoState(new Date(), false);
  } catch (error) {
    sessionStorage.removeItem(DEMO_TAB_KEY);
    throw error;
  }
  // Reload so providers drop any account state and subscriptions.
  window.location.assign(destination);
}

/** Older name, kept for callers outside this folder. */
export const enterDemo = startQuickDemo;

/**
 * Clears every demo record except the viewer's theme, language and avatar, then
 * rebuilds the TISS scenario once and reopens Home.
 */
export function resetDemo(destination = "/") {
  for (const storage of storages()) {
    for (const key of keysOf(storage, isDemoKey)) storage.removeItem(key);
  }
  sessionStorage.setItem(DEMO_TAB_KEY, "1");
  writeQuickDemoState(new Date(), true);
  window.location.assign(destination);
}

/** Removes demo preferences, carts, orders, pools and other demo records from this browser. */
export function clearDemoData() {
  for (const storage of storages()) {
    for (const key of keysOf(storage, (key) => key === PREFERENCES_STORAGE_KEY || isDemoKey(key))) {
      storage.removeItem(key);
    }
  }
  try {
    sessionStorage.removeItem(DEMO_TAB_KEY);
  } catch {
    // Ignore.
  }
}

/** Leaves the demo: clears browser demo data and returns to the entry screen. Accounts are untouched. */
export function exitDemo(destination = "/login") {
  clearDemoData();
  window.location.assign(destination);
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

const nonEmpty = (value: unknown) =>
  (Array.isArray(value) && value.length > 0) ||
  (value !== null && typeof value === "object" && Object.keys(value).length > 0);

/** True when the visitor has done something a reset would undo: a cart, a joined pool, an order or a reservation. */
export function hasDemoProgress(): boolean {
  let local: Storage;
  try {
    local = window.localStorage;
  } catch {
    return false;
  }
  for (const key of keysOf(local, (k) => k.startsWith(DEMO_STORAGE_PREFIX))) {
    if (key.endsWith("-change")) continue;
    const value = readJson(key) as Record<string, unknown> | null;
    if (!value || typeof value !== "object") continue;
    if (key.startsWith("quad:demo-cart:") && nonEmpty(value.lines)) return true;
    if (key === "quad:demo-pools" && Array.isArray(value.pools) && value.pools.some((p) => (p as { joined?: boolean }).joined)) {
      return true;
    }
    if (key === "quad:demo-orders" && (nonEmpty(value.orders) || nonEmpty(value.checkouts))) return true;
    if (key.startsWith("quad:demo-zero-wait:") && nonEmpty(value.reservations)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------

export function TryDemoButton({ className = "", label = "Start Quick Demo" }: { className?: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => {
          try {
            startQuickDemo();
          } catch {
            setFailed(true);
          }
        }}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 text-base font-semibold text-[#141414] transition-[filter] hover:brightness-105 active:brightness-95 sm:w-auto"
      >
        {label} <ArrowRight aria-hidden="true" className="size-[18px]" />
      </button>
      {failed ? (
        <p role="alert" className="mt-2 text-sm text-error">
          Allow browser storage to use the demo.
        </p>
      ) : null}
    </div>
  );
}

const DIALOG =
  "m-0 mt-auto w-full max-w-none rounded-t-2xl bg-raised p-0 text-foreground backdrop:bg-(--color-scrim) sm:m-auto sm:max-w-md sm:rounded-2xl";
const PRIMARY = "inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85";
const SECONDARY = "inline-flex h-12 flex-1 items-center justify-center rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground";

function triggerClass(variant: "button" | "link") {
  return variant === "link"
    ? "inline-flex min-h-11 items-center gap-1.5 font-medium text-foreground underline underline-offset-4"
    : "inline-flex h-12 items-center gap-2 rounded-xl border border-border-strong px-5 text-base font-semibold transition-colors hover:border-foreground active:bg-surface";
}

/** Confirmation dialog shell shared by reset and exit. Focus returns to the trigger on close. */
function useConfirmDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    dialogRef.current?.close();
    triggerRef.current?.focus();
  };
  const open = () => dialogRef.current?.showModal();
  return { dialogRef, triggerRef, open, close };
}

/**
 * Exit with a confirmation that lists exactly what is cleared. Clearing only
 * touches this browser; a Quad account and its data are never affected.
 */
export function ExitDemoButton({ variant = "button" }: { variant?: "button" | "link" }) {
  const { dialogRef, triggerRef, open, close } = useConfirmDialog();
  const [failed, setFailed] = useState(false);
  const id = useId();

  const confirm = () => {
    try {
      exitDemo();
    } catch {
      setFailed(true);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setFailed(false);
          open();
        }}
        className={triggerClass(variant)}
      >
        <LogOut aria-hidden="true" className="size-4" />
        Exit demo
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className={DIALOG}
      >
        <div className="px-5 pt-5 pb-4">
          <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
            Exit the demo?
          </h2>
          <div id={`${id}-body`} className="mt-2 space-y-2 text-[15px] leading-relaxed text-secondary">
            <p>This clears the demo data stored in this browser:</p>
            <ul className="list-disc space-y-0.5 pl-5">
              <li>Demo campus, pickup point and preferences</li>
              <li>Demo carts and simulated orders</li>
              <li>Demo pools, Zero-Wait plans, routines and meetups</li>
            </ul>
            <p>Your theme stays. A Quad account, if you have one, isn&apos;t affected.</p>
          </div>
          {failed ? (
            <p role="alert" className="mt-3 text-sm text-error">
              Couldn&apos;t clear browser storage. Try again.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3 border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={confirm} className={PRIMARY}>
            Clear demo data and exit
          </button>
          <button type="button" onClick={close} className={SECONDARY}>
            Stay in demo
          </button>
        </div>
      </dialog>
    </>
  );
}

/**
 * Reset to a fresh TISS scenario. Asks first only when there is progress to lose
 * (a cart, joined pool, order or reservation).
 */
export function ResetDemoButton({ variant = "button" }: { variant?: "button" | "link" }) {
  const { dialogRef, triggerRef, open, close } = useConfirmDialog();
  const [failed, setFailed] = useState(false);
  const id = useId();

  const run = () => {
    try {
      resetDemo();
    } catch {
      setFailed(true);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setFailed(false);
          if (hasDemoProgress()) open();
          else run();
        }}
        className={triggerClass(variant)}
      >
        <RotateCcw aria-hidden="true" className="size-4" />
        Reset demo
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className={DIALOG}
      >
        <div className="px-5 pt-5 pb-4">
          <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">
            Reset the demo?
          </h2>
          <p id={`${id}-body`} className="mt-2 text-[15px] leading-relaxed text-secondary">
            Your demo carts, pools, orders and pickups are cleared, and TISS Main Campus · Main Gate starts fresh. Your
            theme stays.
          </p>
          {failed ? (
            <p role="alert" className="mt-3 text-sm text-error">
              Couldn&apos;t reset browser storage. Try again.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3 border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={run} className={PRIMARY}>
            Reset demo
          </button>
          <button type="button" onClick={close} className={SECONDARY}>
            Keep my progress
          </button>
        </div>
      </dialog>
    </>
  );
}
