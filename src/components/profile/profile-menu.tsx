"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ChevronsUpDown,
  CircleHelp,
  LogIn,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Plug,
  Receipt,
  RotateCcw,
  Salad,
  ShieldCheck,
  Sun,
  UserRound,
} from "lucide-react";
import { TOOLS, toolsFor } from "@/components/shell/destinations";
import type { ThemeChoice } from "@/lib/client/theme";
import { ThemeToggleButton, useAppearance } from "./appearance";
import { ProfileAvatar } from "./profile-avatar";
import { useSessionActions } from "./session-actions";
import { useIdentity } from "./use-identity";

const ITEM =
  "flex min-h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[14px] text-foreground outline-none hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foreground";

function itemsOf(menu: HTMLElement | null) {
  return Array.from(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
}

/**
 * Sidebar footer: avatar, name and campus, with the theme toggle on the right.
 * The avatar and name open the profile menu (upward); the toggle never does.
 */
export function ProfileRow() {
  const identity = useIdentity();
  const { choice, choose } = useAppearance();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const focusFirst = useRef<"first" | "last">("first");
  const menuId = useId();
  const actions = useSessionActions(() => triggerRef.current);

  const close = (restore = true) => {
    setOpen(false);
    if (restore) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const items = itemsOf(menuRef.current);
    (focusFirst.current === "last" ? items.at(-1) : items[0])?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rowRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  if (identity.mode === "loading") {
    return <div aria-hidden="true" className="h-14 rounded-xl bg-surface dark:bg-raised" />;
  }

  const demo = identity.mode === "demo";
  const signedOut = identity.mode === "signed-out" || identity.mode === "error";
  const tools = demo ? TOOLS : toolsFor(identity.roles);

  const onTriggerKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focusFirst.current = event.key === "ArrowUp" ? "last" : "first";
      setOpen(true);
    }
  };

  const onMenuKey = (event: KeyboardEvent) => {
    const items = itemsOf(menuRef.current);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => items[(i + items.length) % items.length]?.focus();
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        go(index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        go(index - 1);
        break;
      case "Home":
        event.preventDefault();
        go(0);
        break;
      case "End":
        event.preventDefault();
        go(items.length - 1);
        break;
      case "Escape":
        event.preventDefault();
        close();
        break;
      case "Tab":
        close(false);
        break;
    }
  };

  const link = (href: string, label: string, icon: ReactNode) => (
    <Link key={label} href={href} role="menuitem" tabIndex={-1} onClick={() => close(false)} className={ITEM}>
      {icon}
      {label}
    </Link>
  );
  const iconCls = "size-4 shrink-0 text-secondary";

  return (
    <div ref={rowRef} className="relative">
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Profile"
          onKeyDown={onMenuKey}
          className="absolute inset-x-0 bottom-full z-40 mb-2 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-xl border border-border bg-raised p-1.5 shadow-[0_8px_24px_rgb(0_0_0/0.12)]"
        >
          {signedOut ? (
            link("/login", "Sign in", <LogIn aria-hidden="true" className={iconCls} />)
          ) : (
            <>
              {link("/settings#profile", "My profile", <UserRound aria-hidden="true" className={iconCls} />)}
              {link("/orders", "My orders", <Receipt aria-hidden="true" className={iconCls} />)}
              {link("/onboarding", "Campus and pickup", <MapPin aria-hidden="true" className={iconCls} />)}
              {link("/onboarding#preferences", "Food preferences", <Salad aria-hidden="true" className={iconCls} />)}
              {link("/discover", "Connected services", <Plug aria-hidden="true" className={iconCls} />)}
            </>
          )}

          <div role="group" aria-label="Appearance" className="mt-1 border-t border-border px-1 pt-2 pb-1">
            <p aria-hidden="true" className="px-1.5 pb-1.5 text-xs font-medium text-secondary">
              Appearance
            </p>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["light", "Light", Sun],
                  ["dark", "Dark", Moon],
                  ["system", "System", Monitor],
                ] as const
              ).map(([value, label, Icon]) => {
                const checked = choice === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={checked}
                    tabIndex={-1}
                    onClick={() => choose(value as ThemeChoice)}
                    className={`flex h-10 flex-col items-center justify-center gap-0.5 rounded-lg text-xs outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foreground ${
                      checked ? "bg-surface font-semibold text-foreground" : "text-secondary hover:bg-surface"
                    }`}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-1 border-t border-border pt-1">
            {link("/settings/social", "Social privacy", <ShieldCheck aria-hidden="true" className={iconCls} />)}
            {link("/credits", "Help and credits", <CircleHelp aria-hidden="true" className={iconCls} />)}
          </div>

          {tools.length > 0 ? (
            <div role="group" aria-label={demo ? "Campus tools (demo)" : "Campus tools"} className="mt-1 border-t border-border pt-1">
              <p aria-hidden="true" className="px-2.5 pt-1 pb-1 text-xs font-medium text-secondary">
                {demo ? "Campus tools (demo)" : "Campus tools"}
              </p>
              {tools.map((tool) => link(tool.href, tool.label, <tool.icon aria-hidden="true" className={iconCls} />))}
            </div>
          ) : null}

          {!signedOut ? (
            <div className="mt-1 border-t border-border pt-1">
              {demo ? (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    close(false);
                    actions.requestReset();
                  }}
                  className={ITEM}
                >
                  <RotateCcw aria-hidden="true" className={iconCls} />
                  Reset demo
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={actions.signingOut}
                onClick={() => {
                  close(false);
                  if (demo) actions.requestExit();
                  else void actions.signOut();
                }}
                className={ITEM}
              >
                <LogOut aria-hidden="true" className={iconCls} />
                {demo ? "Exit demo" : "Sign out"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-1 rounded-xl bg-surface p-1 dark:bg-raised">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => {
            focusFirst.current = "first";
            setOpen((value) => !value);
          }}
          onKeyDown={onTriggerKey}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-background dark:hover:bg-surface"
        >
          <ProfileAvatar index={signedOut ? null : identity.avatar} name={signedOut ? "?" : identity.name} size={34} />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[14px] font-semibold">{signedOut ? "Signed out" : identity.name}</span>
            {/* The demo label sits on the second line so the name keeps its width. */}
            <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-secondary">
              <span className="truncate">{signedOut ? "Sign in to Quad" : identity.place}</span>
              {demo ? (
                <span className="shrink-0 rounded-md bg-background px-1.5 text-[11px] font-medium dark:bg-surface">Demo</span>
              ) : null}
            </span>
          </span>
          <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
          <span className="sr-only">, profile menu</span>
        </button>
        <ThemeToggleButton />
      </div>
      {actions.dialog}
    </div>
  );
}
