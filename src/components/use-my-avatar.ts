"use client";

import { useSyncExternalStore } from "react";
import { useSession } from "@/components/session/session-provider";
import { CHARACTER_COUNT, characterFor } from "@/components/ui/avatar";

const DEMO_KEY = "quad:avatar";

function readDemo(): number {
  try {
    const saved = Number(localStorage.getItem(DEMO_KEY));
    if (Number.isInteger(saved) && saved >= 0 && saved < CHARACTER_COUNT && localStorage.getItem(DEMO_KEY) !== null) return saved;
    // First visit: a random character, kept for this browser.
    const picked = Math.floor(Math.random() * CHARACTER_COUNT);
    localStorage.setItem(DEMO_KEY, String(picked));
    return picked;
  } catch {
    return 0;
  }
}

let demoIndex: number | null = null;
const subscribe = () => () => {};
const snapshot = () => (demoIndex ??= readDemo());
const serverSnapshot = () => null;

/**
 * The viewer's character. Accounts get one at random, fixed by their id so it
 * follows them across devices; the browser demo picks one per browser.
 * Null before the session is known (render a neutral placeholder).
 */
export function useMyAvatar(): number | null {
  const { state } = useSession();
  const demo = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  if (state.status !== "ready") return null;
  if (state.session.signedIn && state.session.userId) return characterFor(`account:${state.session.userId}`);
  return demo;
}
