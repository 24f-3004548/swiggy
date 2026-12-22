"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { Check, MapPin, TriangleAlert } from "lucide-react";
import { CampusMap } from "@/components/campus/campus-map";
import {
  campusName,
  findCampusInfo,
  hasSchematic,
  hubDescription,
  institutionOf,
  institutions,
  labelFor,
  type CampusInfo,
  type Institution,
} from "@/components/campus/campus-data";
import { SwitchImpactNotice, useSwitchImpact } from "@/components/campus/switch-impact";
import { DemoBadge } from "@/components/demo-badge";
import { Mascot } from "@/components/mascots/mascot";
import { useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";
import { usePreferences } from "@/components/use-preferences";
import { CampusArt } from "./campus-illustrations";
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
        secondary={{ label: "Use the browser demo", href: "/login" }}
      />
    );
  }
  if (state.status === "signed-out") {
    return (
      <StatePanel
        title="Sign in to save your campus"
        body="Or try the browser demo, which saves only on this device."
        action={{ label: "Sign in or try demo", href: "/login?next=/onboarding" }}
      />
    );
  }

  const saved = state.status === "ready" ? state.preferences : null;
  // Keyed so a change from another tab remounts with fresh defaults.
  return (
    <Wizard key={saved ? JSON.stringify(saved) : state.status} saved={saved} recovered={state.status === "invalid"} />
  );
}

// ---------------------------------------------------------------------------
// Language is a browser-only preference until the shared Preferences shape has a field for it.

const LANGUAGE_KEY = "quad:language";
const LANGUAGES = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी · Hindi" },
  { id: "hinglish", label: "Hinglish" },
] as const;
type Language = (typeof LANGUAGES)[number]["id"];

function readLanguage(): Language | null {
  try {
    const raw = window.localStorage.getItem(LANGUAGE_KEY);
    return LANGUAGES.find((l) => l.id === raw)?.id ?? null;
  } catch {
    return null;
  }
}

function writeLanguage(language: Language | null) {
  try {
    if (language) window.localStorage.setItem(LANGUAGE_KEY, language);
    else window.localStorage.removeItem(LANGUAGE_KEY);
  } catch {
    // Optional; the rest of the setup still saves.
  }
}

// ---------------------------------------------------------------------------

function requestsPreferences(location: Location): boolean {
  return new URLSearchParams(location.search).get("step") === "preferences" || location.hash === "#preferences";
}

type StepId = "institution" | "campus" | "pickup" | "preferences";

const STEP_TITLES: Record<StepId, string> = {
  institution: "Choose your institution",
  campus: "Choose your campus",
  pickup: "Choose a pickup point",
  preferences: "Food preferences",
};

const STEP_SHORT: Record<StepId, string> = {
  institution: "Institution",
  campus: "Campus",
  pickup: "Pickup point",
  preferences: "Preferences",
};

type SaveOptions = { skipPreferences?: boolean; acknowledged?: boolean };

type WizardProps = { saved: Preferences | null; recovered: boolean };

function Wizard({ saved, recovered }: WizardProps) {
  const router = useRouter();
  const { save } = usePreferences();
  const allInstitutions = institutions();
  const editing = saved !== null;

  const savedInstitution = saved ? institutionOf(saved.campusId) : undefined;
  const [institutionId, setInstitutionId] = useState(savedInstitution?.id ?? allInstitutions[0]?.id ?? "");
  const institution = allInstitutions.find((i) => i.id === institutionId);
  const soleCampus = (inst: Institution | undefined) => (inst?.campuses.length === 1 ? inst.campuses[0].id : "");
  const [campusId, setCampusId] = useState(saved?.campusId ?? soleCampus(institution));
  const [hubId, setHubId] = useState(saved?.hubId ?? "");
  const [dietary, setDietary] = useState<DietaryPreference | null>(saved?.dietary ?? null);
  const [budgetPaise, setBudgetPaise] = useState<number | null>(saved?.budgetPaise ?? null);
  const [language, setLanguage] = useState<Language | null>(() => (typeof window === "undefined" ? null : readLanguage()));
  const [planRoutine, setPlanRoutine] = useState(false);

  const steps: StepId[] = ["institution", ...((institution?.campuses.length ?? 0) > 1 ? (["campus"] as const) : []), "pickup", "preferences"];
  // "/onboarding?step=preferences" or "/onboarding#preferences" opens the preferences step when a campus is saved.
  // The wizard renders only on the client (after preferences load), so reading the URL here is safe.
  const [stepId, setStepId] = useState<StepId>(() => {
    if (!editing) return "institution";
    return typeof window !== "undefined" && requestsPreferences(window.location) ? "preferences" : "pickup";
  });
  const index = Math.max(0, steps.indexOf(stepId));
  const step = steps[index];

  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Set while the student reviews a cart or pool conflict; holds the pending save. */
  const [confirming, setConfirming] = useState<SaveOptions | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const fieldsRef = useRef<HTMLFieldSetElement>(null);
  const confirmRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  const campus = findCampusInfo(campusId);
  const hub = campus?.hubs.find((h) => h.id === hubId);
  const impact = useSwitchImpact(hub ? hubId : null);

  useEffect(() => {
    // Focus follows navigation between steps, not the first render.
    if (moved.current) headingRef.current?.focus();
  }, [step]);
  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  const go = (target: StepId) => {
    moved.current = true;
    setError(null);
    setConfirming(null);
    setStepId(target);
  };

  const focusFirstChoice = () => fieldsRef.current?.querySelector<HTMLInputElement>("input")?.focus();

  const stepError = (id: StepId): string | null => {
    if (id === "institution" && !institution) return "Choose an institution to continue.";
    if (id === "campus" && !campus) return "Choose a campus to continue.";
    if (id === "pickup" && !hub) return "Choose a pickup point to continue.";
    return null;
  };

  const canJump = (id: StepId) =>
    id === "institution" ||
    (id === "campus" && Boolean(institution)) ||
    (id === "pickup" && Boolean(campus)) ||
    (id === "preferences" && Boolean(hub));

  const next = () => {
    const problem = stepError(step);
    if (problem) {
      setError(problem);
      focusFirstChoice();
      return;
    }
    go(steps[index + 1]);
  };

  const finish = async (options: SaveOptions = {}) => {
    for (const id of steps) {
      const problem = stepError(id);
      if (problem) {
        if (id !== step) go(id);
        setError(problem);
        if (id === step) focusFirstChoice();
        return;
      }
    }
    if (!campus || !hub) return;
    if (impact.hasConflict && !options.acknowledged) {
      setConfirming(options);
      return;
    }
    const keep = options.skipPreferences;
    setSaveError(null);
    setSaving(true);
    const result = await save({
      campusId: campus.id,
      hubId: hub.id,
      dietary: keep ? (saved?.dietary ?? null) : dietary,
      budgetPaise: keep ? (saved?.budgetPaise ?? null) : budgetPaise,
    });
    if (!result.ok) {
      setSaving(false);
      setSaveError(result.message);
      return;
    }
    if (!keep) writeLanguage(language);
    router.push(!keep && planRoutine ? "/routines" : "/");
  };

  const last = index === steps.length - 1;
  const errorId = useId();

  return (
    <div className="max-w-3xl">
      {recovered ? (
        <div role="alert" className="mb-8 flex gap-3 rounded-xl border border-border-strong bg-elevated p-4 text-[15px]">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
          <p>We couldn&apos;t read your saved settings, so this form starts fresh.</p>
        </div>
      ) : null}

      <div className="flex items-center gap-4">
        {!editing && step === "institution" ? <Mascot character="momo" mood="wave" size={64} /> : null}
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {editing ? "Campus and preferences" : "Set up your campus"}
          </h1>
          {!editing && step === "institution" ? (
            <p className="mt-1 text-[17px] text-secondary">Welcome to Quad. Tell us where you collect food.</p>
          ) : null}
        </div>
      </div>

      <Summary institution={institution} campus={campus} hubName={hub?.name ?? null} saved={saved} />

      <Progress steps={steps} index={index} onJump={editing ? go : null} canJump={canJump} />

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (last) void finish();
          else next();
        }}
        className="mt-6"
      >
        <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight focus:outline-none">
          {STEP_TITLES[step]}
        </h2>

        {step === "institution" ? (
          <Choices ref={fieldsRef} legend="Institution" describedBy={error ? errorId : undefined}>
            <div className="grid gap-3">
              {allInstitutions.map((inst) => (
                <OptionCard key={inst.id}>
                  <Radio
                    name="institution"
                    checked={institutionId === inst.id}
                    onChange={() => {
                      setInstitutionId(inst.id);
                      setCampusId(soleCampus(inst));
                      setHubId("");
                      setError(null);
                    }}
                  />
                  <span className="flex flex-wrap items-center gap-2 text-base font-semibold">
                    {inst.name}
                    {inst.primary ? null : <DemoBadge label="For testing" />}
                  </span>
                  <span className="mt-0.5 block text-sm text-secondary">{inst.detail}</span>
                  <span className="mt-0.5 block text-sm text-secondary">
                    {inst.campuses.length > 1
                      ? `${inst.campuses.length} campuses · ${inst.campuses.reduce((n, c) => n + c.hubs.length, 0)} pickup points`
                      : `${inst.campuses[0].hubs.length} pickup points`}
                  </span>
                </OptionCard>
              ))}
            </div>
          </Choices>
        ) : null}

        {step === "campus" && institution ? (
          <Choices ref={fieldsRef} legend={`Campus at ${institution.name}`} describedBy={error ? errorId : undefined}>
            <div className="grid gap-3 sm:grid-cols-2">
              {institution.campuses.map((option) => (
                <CampusCard
                  key={option.id}
                  campus={option}
                  checked={campusId === option.id}
                  onChange={() => {
                    if (campusId !== option.id) setHubId("");
                    setCampusId(option.id);
                    setError(null);
                  }}
                />
              ))}
            </div>
          </Choices>
        ) : null}

        {step === "pickup" && campus ? (
          <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
            <Choices
              ref={fieldsRef}
              legend={`Pickup points at ${campusName(campus)}`}
              describedBy={error ? errorId : `${errorId}-hint`}
              className="mt-0"
            >
              <p id={`${errorId}-hint`} className="mb-3 text-sm text-secondary">
                Orders are dropped here and you collect your own bag.
              </p>
              <div className="grid gap-3">
                {campus.hubs.map((option) => (
                  <OptionCard key={option.id}>
                    <Radio
                      name="hub"
                      checked={hubId === option.id}
                      onChange={() => {
                        setHubId(option.id);
                        setError(null);
                        setConfirming(null);
                      }}
                    />
                    <span className="block text-base font-semibold">{labelFor(campus, option)}</span>
                    <span className="mt-0.5 block text-sm text-secondary">{hubDescription(option)}</span>
                    {saved?.hubId === option.id ? (
                      <span className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium">
                        <Check aria-hidden="true" className="size-3.5 text-brand" strokeWidth={2.5} />
                        Saved pickup point
                      </span>
                    ) : null}
                  </OptionCard>
                ))}
              </div>
            </Choices>
            {hasSchematic(campus.id) ? (
              <div className="lg:sticky lg:top-24">
                <p className="mb-2 text-sm text-secondary">Or tap a point on the schematic. The list has the same choices.</p>
                <CampusMap
                  campusIds={[campus.id]}
                  selectedHubId={hubId || null}
                  currentHubId={saved?.hubId ?? null}
                  interactive={false}
                  onSelect={(id) => {
                    setHubId(id);
                    setError(null);
                    setConfirming(null);
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {step === "preferences" ? (
          <div>
            <p className="mt-2 text-[15px] text-secondary">All optional. They only shape what you see, and you can skip them.</p>
            <Choices legend="Dietary preference" optional>
              <ChipGroup>
                <Chip name="dietary" checked={dietary === null} onChange={() => setDietary(null)}>
                  No preference
                </Chip>
                {DIETARY_OPTIONS.map((option) => (
                  <Chip key={option.id} name="dietary" checked={dietary === option.id} onChange={() => setDietary(option.id)}>
                    {option.label}
                  </Chip>
                ))}
              </ChipGroup>
            </Choices>
            <Choices legend="Budget per meal" optional>
              <ChipGroup>
                <Chip name="budget" checked={budgetPaise === null} onChange={() => setBudgetPaise(null)}>
                  No limit
                </Chip>
                {BUDGET_OPTIONS_PAISE.map((paise) => (
                  <Chip key={paise} name="budget" checked={budgetPaise === paise} onChange={() => setBudgetPaise(paise)}>
                    <span className="tabular-nums">Up to {formatRupees(paise)}</span>
                  </Chip>
                ))}
              </ChipGroup>
            </Choices>
            <Choices legend="Preferred language" optional describedBy={`${errorId}-lang`}>
              <p id={`${errorId}-lang`} className="-mt-1 mb-3 text-sm text-secondary">
                Saved on this device. Food Guide also understands typed Hindi and Hinglish.
              </p>
              <ChipGroup>
                <Chip name="language" checked={language === null} onChange={() => setLanguage(null)}>
                  Any language
                </Chip>
                {LANGUAGES.map((option) => (
                  <Chip key={option.id} name="language" checked={language === option.id} onChange={() => setLanguage(option.id)}>
                    {option.label}
                  </Chip>
                ))}
              </ChipGroup>
            </Choices>
            <fieldset className="mt-8">
              <legend className="mb-3 text-lg font-semibold tracking-tight">
                Meal routine <span className="ml-1 text-sm font-normal text-secondary">Optional</span>
              </legend>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[15px]">
                <input
                  type="checkbox"
                  checked={planRoutine}
                  onChange={(event) => setPlanRoutine(event.target.checked)}
                  className="mt-0.5 size-5 shrink-0 accent-foreground"
                />
                <span>
                  Set up a regular meal time after saving
                  <span className="block text-sm text-secondary">Opens Routines next. Nothing is scheduled until you confirm there.</span>
                </span>
              </label>
            </fieldset>
          </div>
        ) : null}

        {error ? (
          <p id={errorId} role="alert" className="mt-3 text-sm font-medium text-error">
            {error}
          </p>
        ) : null}

        {confirming ? (
          <section aria-labelledby={`${errorId}-confirm`} className="mt-6 space-y-3">
            <h3 id={`${errorId}-confirm`} ref={confirmRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
              Switch to {campus && hub ? labelFor(campus, hub) : "this pickup point"}?
            </h3>
            <SwitchImpactNotice impact={impact} />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => void finish({ ...confirming, acknowledged: true })}
                className="inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-base font-semibold text-background hover:bg-foreground/85 disabled:cursor-wait disabled:opacity-70"
              >
                {saving ? "Saving…" : "Switch and save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(null);
                  if (saved) {
                    setInstitutionId(institutionOf(saved.campusId)?.id ?? institutionId);
                    setCampusId(saved.campusId);
                    setHubId(saved.hubId);
                  }
                }}
                className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground"
              >
                Keep {impact.fromLabel}
              </button>
            </div>
          </section>
        ) : null}

        <div className="sticky bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom))] -mx-4 mt-10 border-t border-border bg-background px-4 py-4 sm:static sm:mx-0 sm:border-0 sm:px-0 lg:bottom-0">
          <div className="flex flex-wrap items-center gap-3">
            {index > 0 ? (
              <button
                type="button"
                onClick={() => go(steps[index - 1])}
                className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-base font-semibold hover:border-foreground"
              >
                Back
              </button>
            ) : null}
            {last ? (
              <button
                type="submit"
                disabled={saving || confirming !== null}
                className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
              >
                {saving ? "Saving…" : editing ? "Save changes" : "Save and see food"}
              </button>
            ) : (
              <button
                type="submit"
                disabled={confirming !== null}
                className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:opacity-60 sm:flex-none"
              >
                Next
              </button>
            )}
            {last ? (
              <button
                type="button"
                disabled={saving || confirming !== null}
                onClick={() => void finish({ skipPreferences: true })}
                className="inline-flex h-12 items-center px-2 text-base font-medium underline underline-offset-4 hover:text-secondary disabled:opacity-60"
              >
                Skip
              </button>
            ) : editing ? (
              <button
                type="button"
                disabled={saving || confirming !== null}
                onClick={() => void finish()}
                className="inline-flex h-12 items-center px-2 text-base font-medium underline underline-offset-4 hover:text-secondary disabled:opacity-60"
              >
                Save changes
              </button>
            ) : null}
            {editing ? (
              <Link href="/" className="inline-flex h-12 items-center px-2 text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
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
    </div>
  );
}

function Summary({
  institution,
  campus,
  hubName,
  saved,
}: {
  institution: Institution | undefined;
  campus: CampusInfo | undefined;
  hubName: string | null;
  saved: Preferences | null;
}) {
  const savedCampus = saved ? findCampusInfo(saved.campusId) : undefined;
  const savedHub = savedCampus?.hubs.find((h) => h.id === saved?.hubId);
  return (
    <section aria-label="Your campus and pickup point" className="mt-6 rounded-xl border border-border bg-elevated px-4 py-3 text-[15px]">
      <p className="flex items-start gap-2">
        <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="text-secondary">Choosing: </span>
          <span className="font-medium">
            {[institution?.name, campus && institution && institution.campuses.length > 1 ? campusName(campus) : null, hubName]
              .filter(Boolean)
              .join(" · ") || "Nothing chosen yet"}
          </span>
          {hubName ? null : <span className="text-secondary"> · pickup point not chosen yet</span>}
        </span>
      </p>
      {savedCampus && savedHub ? (
        <p className="mt-1 pl-6 text-sm text-secondary">Saved now: {labelFor(savedCampus, savedHub)}</p>
      ) : null}
    </section>
  );
}

function Progress({
  steps,
  index,
  onJump,
  canJump,
}: {
  steps: StepId[];
  index: number;
  onJump: ((id: StepId) => void) | null;
  canJump: (id: StepId) => boolean;
}) {
  return (
    <nav aria-label="Setup steps" className="mt-6">
      <p className="text-sm font-medium text-secondary">
        Step {index + 1} of {steps.length}
      </p>
      <ol className="mt-2 flex gap-1.5">
        {steps.map((id, i) => {
          const bar = <span aria-hidden="true" className={`block h-1.5 rounded-full ${i <= index ? "bg-brand" : "bg-border"}`} />;
          const text = <span className={`mt-1.5 block truncate text-[13px] ${i === index ? "font-semibold" : "text-secondary"}`}>{STEP_SHORT[id]}</span>;
          return (
            <li key={id} className="min-w-0 flex-1" aria-current={i === index ? "step" : undefined}>
              {onJump && i !== index && canJump(id) ? (
                <button type="button" onClick={() => onJump(id)} className="block min-h-11 w-full text-left">
                  {bar}
                  {text}
                </button>
              ) : (
                <div className="min-h-11">
                  {bar}
                  {text}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function CampusCard({ campus, checked, onChange }: { campus: CampusInfo; checked: boolean; onChange: () => void }) {
  return (
    <label className="option-card group relative block cursor-pointer overflow-hidden rounded-2xl border border-border transition-colors hover:border-border-strong has-[:checked]:border-foreground has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-foreground)]">
      <Radio name="campus" checked={checked} onChange={onChange} />
      <span className="block border-b border-border bg-elevated px-4 pt-4">
        <CampusArtSlot campusId={campus.id} />
      </span>
      <span className="block p-4 pr-10">
        <span className="block text-lg font-semibold">{campusName(campus)}</span>
        {campus.officialName && campus.officialName !== campusName(campus) ? (
          <span className="mt-0.5 block text-sm text-secondary">{campus.officialName}</span>
        ) : null}
        <span className="mt-1 block text-sm text-secondary">
          {campus.hubs.length} proposed pickup {campus.hubs.length === 1 ? "point" : "points"}
        </span>
      </span>
      <span aria-hidden="true" className="pointer-events-none absolute right-4 bottom-5 size-2.5 rounded-full bg-brand opacity-0 group-has-[:checked]:opacity-100" />
    </label>
  );
}

function CampusArtSlot({ campusId }: { campusId: string }) {
  return <CampusArt campusId={campusId} className="mx-auto block h-24 w-full max-w-xs sm:h-28" />;
}

type ChoicesProps = {
  legend: string;
  optional?: boolean;
  className?: string;
  describedBy?: string;
  children: ReactNode;
  ref?: Ref<HTMLFieldSetElement>;
};

function Choices({ legend, optional, className = "mt-6", describedBy, children, ref }: ChoicesProps) {
  return (
    <fieldset ref={ref} aria-describedby={describedBy} className={className}>
      <legend className={optional ? "mb-3 text-lg font-semibold tracking-tight" : "sr-only"}>
        {legend}
        {optional ? <span className="ml-1 text-sm font-normal text-secondary">Optional</span> : null}
      </legend>
      {children}
    </fieldset>
  );
}

function Radio({ name, checked, onChange }: { name: string; checked: boolean; onChange: () => void }) {
  return (
    <input
      type="radio"
      name={name}
      checked={checked}
      onChange={onChange}
      className="absolute inset-0 size-full cursor-pointer appearance-none rounded-[inherit] opacity-0"
    />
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
