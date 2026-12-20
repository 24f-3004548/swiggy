"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { TriangleAlert } from "lucide-react";
import { DemoBadge } from "@/components/demo-badge";
import { useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { usePreferences } from "@/components/use-preferences";
import { DEMO_CAMPUSES, findCampus } from "@/lib/demo/fixture";
import { formatRupees } from "@/lib/demo/format";
import {
  BUDGET_OPTIONS_PAISE,
  DIETARY_OPTIONS,
  type DietaryPreference,
  type Preferences,
} from "@/lib/demo/preferences";

export function OnboardingForm() {
  const { state } = usePreferences();
  const { retry } = useSession();

  if (state.status === "loading") {
    return <div aria-busy="true" aria-label="Loading your settings" className="h-96" />;
  }
  if (state.status === "session-error") {
    return (
      <StatePanel
        tone="error"
        title="Couldn't load your session"
        body={state.message}
        action={{ label: "Try again", onClick: retry }}
      />
    );
  }
  if (state.status === "signed-out") {
    return (
      <StatePanel
        title="Sign in to save your campus"
        action={{ label: "Sign in", href: "/login?next=/onboarding" }}
      />
    );
  }

  const saved = state.status === "ready" ? state.preferences : null;
  // Keyed so a change from another tab remounts with fresh defaults.
  return (
    <Form
      key={saved ? JSON.stringify(saved) : state.status}
      saved={saved}
      recovered={state.status === "invalid"}
    />
  );
}

type FormProps = { saved: Preferences | null; recovered: boolean };

function Form({ saved, recovered }: FormProps) {
  const router = useRouter();
  const { save } = usePreferences();
  const hubErrorRef = useRef<HTMLFieldSetElement>(null);

  const onlyCampus = DEMO_CAMPUSES.length === 1 ? DEMO_CAMPUSES[0] : undefined;
  const [campusId, setCampusId] = useState(saved?.campusId ?? onlyCampus?.id ?? "");
  const [hubId, setHubId] = useState(saved?.hubId ?? "");
  const [dietary, setDietary] = useState<DietaryPreference | null>(saved?.dietary ?? null);
  const [budgetPaise, setBudgetPaise] = useState<number | null>(saved?.budgetPaise ?? null);
  const [hubError, setHubError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const campus = findCampus(campusId);
  const editing = saved !== null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!campus || !campus.hubs.some((hub) => hub.id === hubId)) {
      setHubError(true);
      hubErrorRef.current?.querySelector("input")?.focus();
      return;
    }
    setSaveError(null);
    setSaving(true);
    const result = await save({ campusId: campus.id, hubId, dietary, budgetPaise });
    if (!result.ok) {
      setSaving(false);
      setSaveError(result.message);
      return;
    }
    router.push("/");
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="max-w-2xl">
      {recovered ? (
        <div role="alert" className="mb-8 flex gap-3 rounded-xl border border-border-strong bg-elevated p-4 text-[15px]">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
          <p>We couldn&apos;t read your saved settings, so this form starts fresh.</p>
        </div>
      ) : null}

      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        {editing ? "Campus and preferences" : "Set up your campus"}
      </h1>
      <p className="mt-3 text-[17px] leading-relaxed text-secondary">
        Pick where you collect food. Dietary and budget choices are optional and only shape what
        you see.
      </p>

      <Fieldset legend="Campus" className="mt-10">
        <div className="grid gap-3">
          {DEMO_CAMPUSES.map((option) => (
            <OptionCard key={option.id}>
              <input
                type="radio"
                name="campus"
                value={option.id}
                checked={campusId === option.id}
                onChange={() => {
                  setCampusId(option.id);
                  setHubId("");
                }}
                className="absolute inset-0 size-full cursor-pointer appearance-none rounded-[inherit] opacity-0"
              />
              <span className="flex items-center gap-2 text-base font-semibold">
                {option.name}
                <DemoBadge />
              </span>
              <span className="mt-0.5 block text-sm text-secondary">
                {option.hubs.length} pickup hubs
              </span>
            </OptionCard>
          ))}
        </div>
      </Fieldset>

      {campus ? (
        <Fieldset
          ref={hubErrorRef}
          legend="Pickup hub"
          className="mt-10"
          describedBy={hubError ? "hub-error" : "hub-hint"}
        >
          <p id="hub-hint" className="-mt-1 mb-3 text-sm text-secondary">
            Orders are dropped here and you collect your own bag.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {campus.hubs.map((hub) => (
              <OptionCard key={hub.id}>
                <input
                  type="radio"
                  name="hub"
                  value={hub.id}
                  checked={hubId === hub.id}
                  onChange={() => {
                    setHubId(hub.id);
                    setHubError(false);
                  }}
                  className="absolute inset-0 size-full cursor-pointer appearance-none rounded-[inherit] opacity-0"
                />
                <span className="block text-base font-semibold">{hub.name}</span>
                <span className="mt-0.5 block text-sm text-secondary">{hub.location}</span>
                <span className="mt-0.5 block text-sm text-secondary">{hub.access}</span>
              </OptionCard>
            ))}
          </div>
          {hubError ? (
            <p id="hub-error" className="mt-3 text-sm font-medium text-error">
              Choose a pickup hub to continue.
            </p>
          ) : null}
        </Fieldset>
      ) : null}

      <Fieldset legend="Dietary preference" optional className="mt-10">
        <ChipGroup>
          <Chip name="dietary" checked={dietary === null} onChange={() => setDietary(null)}>
            No preference
          </Chip>
          {DIETARY_OPTIONS.map((option) => (
            <Chip
              key={option.id}
              name="dietary"
              checked={dietary === option.id}
              onChange={() => setDietary(option.id)}
            >
              {option.label}
            </Chip>
          ))}
        </ChipGroup>
      </Fieldset>

      <Fieldset legend="Budget per meal" optional className="mt-10">
        <ChipGroup>
          <Chip name="budget" checked={budgetPaise === null} onChange={() => setBudgetPaise(null)}>
            No limit
          </Chip>
          {BUDGET_OPTIONS_PAISE.map((paise) => (
            <Chip
              key={paise}
              name="budget"
              checked={budgetPaise === paise}
              onChange={() => setBudgetPaise(paise)}
            >
              <span className="tabular-nums">Up to {formatRupees(paise)}</span>
            </Chip>
          ))}
        </ChipGroup>
      </Fieldset>

      <div className="sticky bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom))] -mx-4 mt-12 border-t border-border bg-background px-4 py-4 sm:static sm:mx-0 sm:border-0 sm:px-0 lg:bottom-0">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-wait disabled:opacity-70 sm:flex-none"
          >
            {saving ? "Saving…" : editing ? "Save changes" : "Save and see food"}
          </button>
          {editing ? (
            <Link
              href="/"
              className="text-[15px] font-medium underline underline-offset-4 hover:text-secondary"
            >
              Cancel
            </Link>
          ) : null}
        </div>
        {saveError ? (
          <p role="alert" className="mt-3 text-sm text-error">
            {saveError}
          </p>
        ) : null}
      </div>
    </form>
  );
}

type FieldsetProps = {
  legend: string;
  optional?: boolean;
  className?: string;
  describedBy?: string;
  children: ReactNode;
  ref?: Ref<HTMLFieldSetElement>;
};

function Fieldset({ legend, optional, className = "", describedBy, children, ref }: FieldsetProps) {
  return (
    <fieldset ref={ref} aria-describedby={describedBy} className={className}>
      <legend className="mb-3 text-lg font-semibold tracking-tight">
        {legend}
        {optional ? " " : null}
        {optional ? <span className="ml-1 text-sm font-normal text-secondary">Optional</span> : null}
      </legend>
      {children}
    </fieldset>
  );
}

function OptionCard({ children }: { children: ReactNode }) {
  return (
    <label className="option-card group relative block cursor-pointer rounded-xl border border-border p-4 pr-10 transition-colors hover:border-border-strong has-[:checked]:border-foreground has-[:checked]:bg-elevated has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-foreground)]">
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-4 right-4 size-2.5 rounded-full bg-brand opacity-0 group-has-[:checked]:opacity-100"
      />
    </label>
  );
}

function ChipGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}

type ChipProps = { name: string; checked: boolean; onChange: () => void; children: ReactNode };

function Chip({ name, checked, onChange, children }: ChipProps) {
  return (
    <label className="option-card relative inline-flex h-11 cursor-pointer items-center rounded-lg border border-border px-4 text-[15px] transition-colors hover:border-border-strong has-[:checked]:border-foreground has-[:checked]:bg-foreground has-[:checked]:font-medium has-[:checked]:text-background">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-[inherit] opacity-0"
      />
      {children}
    </label>
  );
}
