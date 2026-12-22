"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { StatePanel } from "@/components/ui/state-panel";
import type { BlockedUser, SocialSettings } from "@/lib/client/social-types";
import { ConfirmDialog } from "./confirm-dialog";
import { CampusOffPanel } from "./social-gate";
import { errorText, SocialProvider, useSocial } from "./social-provider";
import { useSocialResource } from "./use-social-resource";

export function SocialSettingsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading settings" className="max-w-2xl space-y-3 motion-safe:animate-pulse">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="h-20 rounded-2xl bg-surface" />
      ))}
    </div>
  );
}

export function SocialSettingsView() {
  return (
    <SocialProvider>
      <SettingsPage />
    </SocialProvider>
  );
}

type Key = Exclude<keyof SocialSettings, "version">;
type SaveState = { key: Key; status: "saving" | "saved" | "error"; message?: string } | null;

function SettingsPage() {
  const { settings, reloadSettings, saveSettings, simulated } = useSocial();
  const [save, setSave] = useState<SaveState>(null);
  const lastChange = useRef<{ key: Key; changes: Partial<Record<Key, boolean>> } | null>(null);

  const apply = async (key: Key, changes: Partial<Record<Key, boolean>>) => {
    lastChange.current = { key, changes };
    setSave({ key, status: "saving" });
    const result = await saveSettings(changes);
    setSave(result.ok ? { key, status: "saved" } : { key, status: "error", message: result.message });
  };

  const header = (
    <header>
      <h1 className="flex flex-wrap items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        Privacy and safety
        {simulated ? <DemoBadge label="Simulated" /> : null}
      </h1>
      <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-secondary">
        Social features are optional. Ordering, pools and Food Guide work the same with everything here turned off.
      </p>
    </header>
  );

  if (settings.status === "loading") {
    return (
      <div className="space-y-8 pb-10">
        {header}
        <SocialSettingsSkeleton />
      </div>
    );
  }
  if (settings.status === "signed-out") {
    return (
      <div className="space-y-8 pb-10">
        {header}
        <StatePanel title="Sign in to manage social settings" action={{ label: "Sign in", href: "/login" }} />
      </div>
    );
  }
  if (settings.status === "error") {
    return (
      <div className="space-y-8 pb-10">
        {header}
        <StatePanel
          tone="error"
          title="Couldn't load your settings"
          body={`${settings.message} Social discovery stays hidden until they load.`}
          action={{ label: "Try again", onClick: reloadSettings }}
        />
      </div>
    );
  }

  if (settings.status === "campus-off") {
    return (
      <div className="space-y-8 pb-10">
        {header}
        <CampusOffPanel feature="DineTogether and Food Circles" />
      </div>
    );
  }

  const s = settings.settings;
  const statusFor = (key: Key) => (save?.key === key ? save : null);
  const retry = () => lastChange.current && void apply(lastChange.current.key, lastChange.current.changes);

  return (
    <div className="space-y-10 pb-10">
      {header}

      <section aria-labelledby="social-switches" className="max-w-2xl">
        <h2 id="social-switches" className="text-2xl font-semibold tracking-tight">
          Social features
        </h2>
        <ul className="mt-4 divide-y divide-border rounded-2xl border border-border">
          <Toggle
            label="Use DineTogether and Food Circles"
            description="Turn off to hide social discovery everywhere. Nothing about ordering changes."
            checked={s.enabled}
            onChange={(v) => void apply("enabled", { enabled: v })}
            save={statusFor("enabled")}
            onRetry={retry}
          />
          <Toggle
            label="Let other students see me"
            description="Off withdraws you from every list right away. Your joined meals and circles stay private."
            checked={s.discoverable}
            disabledReason={s.enabled ? null : "Turn on social features first."}
            onChange={(v) =>
              void apply("discoverable", v ? { discoverable: true } : { discoverable: false, openSeatVisible: false, showInCircles: false })
            }
            save={statusFor("discoverable")}
            onRetry={retry}
          />
          <Toggle
            label="Show me on Open Seat"
            description="When you join a meal, others going see only your first name and initial. Off by default."
            checked={s.openSeatVisible}
            disabledReason={!s.enabled ? "Turn on social features first." : !s.discoverable ? "Turn on “Let other students see me” first." : null}
            onChange={(v) => void apply("openSeatVisible", { openSeatVisible: v })}
            save={statusFor("openSeatVisible")}
            onRetry={retry}
          />
          <Toggle
            label="Count me in circle member totals"
            description="Totals are shown only when a circle has 3 or more members. You're never listed by name."
            checked={s.showInCircles}
            disabledReason={!s.enabled ? "Turn on social features first." : !s.discoverable ? "Turn on “Let other students see me” first." : null}
            onChange={(v) => void apply("showInCircles", { showInCircles: v })}
            save={statusFor("showInCircles")}
            onRetry={retry}
          />
        </ul>
      </section>

      <BlockedPeople />

      <aside aria-labelledby="reports-private" className="max-w-2xl rounded-2xl bg-surface p-5">
        <h2 id="reports-private" className="flex items-center gap-2 text-[17px] font-semibold">
          <ShieldCheck aria-hidden="true" className="size-5" />
          Reports are private
        </h2>
        <p className="mt-1 text-[15px] text-secondary">
          Use Report on any meal, Open Seat attendee or circle. Only campus moderators read reports, and the person
          reported isn&apos;t told who sent it.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5">
          <Link href="/dine-together" className="inline-flex min-h-11 items-center text-[15px] font-medium underline underline-offset-4">
            DineTogether
          </Link>
          <Link href="/circles" className="inline-flex min-h-11 items-center text-[15px] font-medium underline underline-offset-4">
            Food Circles
          </Link>
        </div>
      </aside>
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  disabledReason = null,
  onChange,
  save,
  onRetry,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabledReason?: string | null;
  onChange: (value: boolean) => void;
  save: SaveState;
  onRetry: () => void;
}) {
  const id = useId();
  const disabled = disabledReason !== null || save?.status === "saving";
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-4 sm:px-5">
      <div className="min-w-0">
        <label htmlFor={id} className="text-[15px] font-semibold">
          {label}
        </label>
        <p id={`${id}-desc`} className="mt-0.5 text-sm text-secondary">
          {description}
          {disabledReason ? <span className="mt-1 block">{disabledReason}</span> : null}
        </p>
        <p aria-live="polite" className="mt-1 min-h-5 text-sm">
          {save?.status === "saving" ? (
            <span className="text-secondary">Saving…</span>
          ) : save?.status === "saved" ? (
            <span className="inline-flex items-center gap-1 text-success">
              <Check aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
              Saved
            </span>
          ) : save?.status === "error" ? (
            <span className="text-error">
              {save.message}{" "}
              <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">
                Try again
              </button>
            </span>
          ) : null}
        </p>
      </div>
      <span className="relative inline-flex h-11 shrink-0 items-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-describedby={`${id}-desc`}
          onChange={(event) => onChange(event.target.checked)}
          className="peer absolute inset-0 z-10 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className="flex h-7 w-12 items-center rounded-full bg-border-strong p-0.5 transition-colors peer-checked:bg-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground peer-disabled:opacity-50 [&>span]:transition-transform peer-checked:[&>span]:translate-x-5"
        >
          <span className="size-6 rounded-full bg-background shadow-sm" />
        </span>
      </span>
    </li>
  );
}

function BlockedPeople() {
  const { adapter, scope } = useSocial();
  const { state, reload, set } = useSocialResource(adapter, scope, "blocks", (a) => a.listBlocks());
  const [target, setTarget] = useState<BlockedUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const busyRef = useRef(false);

  const unblock = async (person: BlockedUser) => {
    if (!adapter || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      set(await adapter.unblock(person.socialId));
      setTarget(null);
      setAnnouncement(`Unblocked ${person.displayName}.`);
    } catch (err) {
      setError(errorText(err, "Couldn't unblock. Try again."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="blocked-people" className="max-w-2xl">
      <h2 id="blocked-people" className="text-2xl font-semibold tracking-tight">
        Blocked people
      </h2>
      <p className="mt-1 text-[15px] text-secondary">
        People you block don&apos;t appear in your meals or Open Seat lists, and you don&apos;t appear in theirs.
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {state.status === "loading" ? (
        <div aria-busy="true" aria-label="Loading blocked people" className="mt-4 h-16 rounded-2xl bg-surface motion-safe:animate-pulse" />
      ) : state.status === "error" ? (
        <div className="mt-4">
          <StatePanel tone="error" title="Couldn't load blocked people" body={state.message} action={{ label: "Try again", onClick: reload }} />
        </div>
      ) : state.data.blocks.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-border px-5 py-4 text-[15px] text-secondary">You haven&apos;t blocked anyone.</p>
      ) : (
        <ul aria-label="Blocked people" className="mt-4 divide-y divide-border rounded-2xl border border-border">
          {state.data.blocks.map((person) => (
            <li key={person.socialId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-5">
              <span className="text-[15px] font-medium">{person.displayName}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTarget(person);
                }}
                aria-label={`Unblock ${person.displayName}`}
                className="inline-flex h-11 items-center rounded-xl px-3 text-sm font-medium underline underline-offset-4 hover:bg-elevated"
              >
                Unblock
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={target !== null}
        title={target ? `Unblock ${target.displayName}?` : "Unblock"}
        body="They may appear in your Open Seat lists again, and you in theirs. They aren't told."
        confirmLabel="Unblock"
        busy={busy}
        error={error}
        onCancel={() => setTarget(null)}
        onConfirm={() => target && void unblock(target)}
      />
    </section>
  );
}
