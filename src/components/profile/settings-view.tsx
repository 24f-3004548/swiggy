"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { ChevronRight, CircleHelp, LogIn, LogOut, Monitor, Moon, RotateCcw, Salad, ShieldCheck, Sun } from "lucide-react";
import { MORE_FROM_QUAD, TOOLS, toolsFor } from "@/components/shell/destinations";
import { useSwiggy } from "@/components/swiggy/use-swiggy";
import { SwiggyStatusChip } from "@/components/swiggy/swiggy-connection";
import type { ThemeChoice } from "@/lib/client/theme";
import { useAppearance } from "./appearance";
import { DisplayNameEditor } from "./display-name-editor";
import { ProfileAvatar } from "./profile-avatar";
import { useSessionActions } from "./session-actions";
import { useIdentity } from "./use-identity";
import { LANGUAGE_OPTIONS, useLanguage } from "./use-language";

function Section({ id, title, children, className = "" }: { id: string; title: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`scroll-mt-24 border-t border-border pt-6 ${className}`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function RowLink({ href, icon, label, hint }: { href: string; icon: ReactNode; label: string; hint?: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-12 items-center gap-3 rounded-lg px-2 transition-colors hover:bg-surface active:bg-surface">
        <span className="flex size-5 items-center justify-center text-secondary">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium">{label}</span>
          {hint ? <span className="block text-[13px] text-secondary">{hint}</span> : null}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 text-muted" />
      </Link>
    </li>
  );
}

const THEMES: readonly { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

const CARD =
  "relative flex min-h-14 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foreground";

/** /settings: profile, appearance, language, services, privacy and the session controls. */
export function SettingsView() {
  const identity = useIdentity();
  const { choice, choose } = useAppearance();
  const { language, setLanguage } = useLanguage();
  const swiggy = useSwiggy();
  const resetRef = useRef<HTMLButtonElement>(null);
  const actions = useSessionActions(() => resetRef.current);

  const demo = identity.mode === "demo";
  const account = identity.mode === "account";
  const signedOut = identity.mode === "signed-out" || identity.mode === "error";
  const tools = demo ? TOOLS : toolsFor(identity.roles);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6 sm:px-6 lg:pt-10">
      <h1 className="text-3xl font-bold tracking-tight">Settings</h1>

      <section id="profile" aria-label="Profile" className="mt-5 scroll-mt-24 pb-6">
        <div className="flex items-start gap-4">
          {identity.mode === "loading" ? (
            <span aria-hidden="true" className="size-16 rounded-full bg-surface" />
          ) : (
            <ProfileAvatar index={signedOut ? null : identity.avatar} name={identity.name} size={64} />
          )}
          <div className="min-w-0 flex-1">
            {account ? (
              <DisplayNameEditor fallback={identity.name} />
            ) : (
              <p className="flex items-center gap-2 text-xl font-semibold tracking-tight">
                {signedOut ? "Signed out" : identity.name}
                {demo ? (
                  <span className="rounded-md bg-surface px-1.5 py-0.5 text-xs font-medium text-secondary">Demo</span>
                ) : null}
              </p>
            )}
            <p className="mt-1 text-[15px] text-secondary">
              {identity.place}
              {identity.pickup ? ` · ${identity.pickup}` : ""}
            </p>
            {demo ? <p className="mt-1 text-[13px] text-muted">The demo name can&apos;t be changed.</p> : null}
            <Link href="/onboarding" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
              Change campus and pickup
            </Link>
          </div>
        </div>
      </section>

      <Section id="more" title="More from Quad" className="lg:hidden">
        <ul className="grid grid-cols-1 sm:grid-cols-2">
          {MORE_FROM_QUAD.map(({ href, label, icon: Icon }) => (
            <RowLink key={href} href={href} label={label} icon={<Icon aria-hidden="true" className="size-[18px]" />} />
          ))}
        </ul>
      </Section>

      <Section id="appearance" title="Appearance">
        <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-2">
          {THEMES.map(({ value, label, icon: Icon }) => {
            const checked = choice === value;
            return (
              <label key={value} className={`${CARD} ${checked ? "border-foreground bg-surface font-semibold" : "border-border hover:border-border-strong"}`}>
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={checked}
                  onChange={() => choose(value)}
                  className="absolute inset-0 size-full cursor-pointer appearance-none rounded-xl opacity-0"
                />
                <Icon aria-hidden="true" className="size-[18px] shrink-0" />
                <span className="text-[15px]">{label}</span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-[13px] text-secondary">System follows your device. Kept in this browser{account ? " and your account" : ""}.</p>
      </Section>

      <Section id="food" title="Food and language">
        <ul>
          <RowLink
            href="/onboarding#preferences"
            label="Food preferences"
            hint="Dietary and budget"
            icon={<Salad aria-hidden="true" className="size-[18px]" />}
          />
        </ul>
        <fieldset className="mt-3">
          <legend className="text-sm font-medium text-secondary">Food Guide language</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {LANGUAGE_OPTIONS.map((option) => {
              const checked = language === option.id;
              return (
                <label key={option.id} className={`${CARD} ${checked ? "border-foreground bg-surface" : "border-border hover:border-border-strong"}`}>
                  <input
                    type="radio"
                    name="language"
                    value={option.id}
                    checked={checked}
                    onChange={() => setLanguage(option.id)}
                    className="absolute inset-0 size-full cursor-pointer appearance-none rounded-xl opacity-0"
                  />
                  <span className="leading-tight">
                    <span lang={option.id === "hi" ? "hi" : undefined} className={`block text-[15px] ${checked ? "font-semibold" : ""}`}>
                      {option.label}
                    </span>
                    <span className="block text-xs text-secondary">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </Section>

      <Section id="services" title="Connected services">
        <SwiggyStatusChip swiggy={swiggy} />
        <p className="mt-2 text-[13px] text-secondary">Live Swiggy listings need a Quad account. The demo stays simulated.</p>
      </Section>

      <Section id="privacy" title="Privacy and help">
        <ul>
          <RowLink href="/settings/social" label="Social privacy" hint="Who can find you and invite you" icon={<ShieldCheck aria-hidden="true" className="size-[18px]" />} />
          <RowLink href="/credits" label="Help and credits" icon={<CircleHelp aria-hidden="true" className="size-[18px]" />} />
        </ul>
      </Section>

      {tools.length > 0 ? (
        <Section id="tools" title={demo ? "Campus tools (demo)" : "Campus tools"}>
          <ul className="grid grid-cols-1 sm:grid-cols-2">
            {tools.map(({ href, label, icon: Icon }) => (
              <RowLink key={href} href={href} label={label} icon={<Icon aria-hidden="true" className="size-[18px]" />} />
            ))}
          </ul>
        </Section>
      ) : null}

      <Section id="session" title={demo ? "Demo" : "Account"} className="pb-4">
        {demo ? (
          <div className="flex flex-wrap gap-3">
            <button
              ref={resetRef}
              type="button"
              aria-haspopup="dialog"
              onClick={actions.requestReset}
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground active:bg-surface"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Reset demo
            </button>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={actions.requestExit}
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground active:bg-surface"
            >
              <LogOut aria-hidden="true" className="size-4" />
              Exit demo
            </button>
          </div>
        ) : account ? (
          <button
            type="button"
            disabled={actions.signingOut}
            onClick={() => void actions.signOut()}
            className="inline-flex h-12 items-center gap-2 rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground active:bg-surface disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="size-4" />
            {actions.signingOut ? "Signing out…" : "Sign out"}
          </button>
        ) : (
          <Link
            href="/login"
            className="inline-flex h-12 items-center gap-2 rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground"
          >
            <LogIn aria-hidden="true" className="size-4" />
            Sign in
          </Link>
        )}
        <p className="mt-4 text-xs text-muted">Swiggy Quad is an independent competition prototype. Nothing is ordered or charged.</p>
      </Section>
      {actions.dialog}
    </div>
  );
}
