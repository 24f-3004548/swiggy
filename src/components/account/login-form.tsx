"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { demoTab } from "@/lib/client/demo-mode";
import { hubLabelById } from "@/lib/client/campus";
import { DemoBadge } from "@/components/demo-badge";
import { ExitDemoButton, ResetDemoButton, TryDemoButton } from "@/components/onboarding/demo-session";
import { QuickDemoEntry } from "@/components/onboarding/quick-demo-entry";
import { sessionMode, useSession } from "@/components/session/session-provider";
import { usePreferences } from "@/components/use-preferences";
import { SwiggyStatusChip } from "@/components/swiggy/swiggy-connection";
import { useSwiggy } from "@/components/swiggy/use-swiggy";

type Swiggy = ReturnType<typeof useSwiggy>;

/** Only same-site paths; anything else returns home. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/";
}

export function LoginView() {
  const { state, retry } = useSession();
  const mode = sessionMode(state);
  const next = safeNext(useSearchParams().get("next"));

  if (mode === "loading") return <div aria-busy="true" aria-label="Loading account" className="h-96" />;
  if (mode === "account") return <SignedIn />;
  if (mode === "demo") {
    const apiAvailable = state.status === "ready" && state.apiAvailable;
    return <DemoOnly next={next} canSignIn={apiAvailable && demoTab()} />;
  }
  // Signed out, or the account service isn't responding. The browser demo works either way.
  return <Entry next={next} serviceError={mode === "error" ? (state.status === "error" ? state.message : "") : null} onRetry={retry} />;
}

type DataState = { demo: string; account: string };

/** The three separate places data can live, stated plainly. */
function swiggyText(view: Swiggy["view"]): string {
  switch (view.kind) {
    case "loading":
      return "Checking…";
    case "needs-account":
      return "Needs a Quad account";
    case "error":
      return "Status unknown";
    case "ready":
      return {
        connected: "Connected, read-only",
        disconnected: "Not connected",
        expired: "Session expired",
        unavailable: "Not available on this server",
      }[view.status.state];
  }
}

function DataSummary({ demo, account, swiggy }: DataState & { swiggy: Swiggy }) {
  const rows: [string, string][] = [
    ["Browser demo data", demo],
    ["Quad account", account],
    ["Swiggy connection", swiggyText(swiggy.view)],
  ];
  return (
    <dl aria-label="Where your data lives" className="mt-6 grid gap-px overflow-hidden rounded-xl border border-border bg-border text-[14px] sm:grid-cols-3">
      {rows.map(([term, value]) => (
        <div key={term} className="bg-background px-4 py-3">
          <dt className="text-secondary">{term}</dt>
          <dd className="mt-0.5 font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SwiggyChoice({ swiggy }: { swiggy: Swiggy }) {
  return (
    <>
      <p className="mt-2 text-[15px] leading-relaxed text-secondary">
        Connect Swiggy — browse live Swiggy listings near TISS, read-only. Needs a Quad account; you sign in on
        Swiggy&apos;s page.
      </p>
      <p className="mt-3">
        <SwiggyStatusChip swiggy={swiggy} />
      </p>
    </>
  );
}


function Entry({ next, serviceError, onRetry }: { next: string; serviceError: string | null; onRetry: () => void }) {
  return (
    <div>
      <QuickDemoEntry
        signInHref="#sign-in"
        notice={
          serviceError !== null ? (
            <div role="alert" className="max-w-md rounded-xl border border-border-strong bg-elevated p-4 text-[15px]">
              <p className="font-medium">The account service isn&apos;t responding.</p>
              <p className="mt-1 text-secondary">{serviceError || "Couldn't load your session."} Quick Demo still works.</p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 inline-flex h-11 items-center rounded-xl border border-border-strong px-4 text-[15px] font-semibold hover:border-foreground"
              >
                Try again
              </button>
            </div>
          ) : null
        }
      />
      <section id="sign-in" aria-labelledby="sign-in-title" className="mt-16 max-w-md scroll-mt-24 border-t border-border pt-8">
        <h2 id="sign-in-title" className="text-xl font-semibold tracking-tight">
          Sign in
        </h2>
        <SignInForm next={next} />
      </section>
    </div>
  );
}

function SignedIn() {
  const swiggy = useSwiggy();
  const { signOut, state } = useSession();
  const role = state.status === "ready" ? (state.session.role ?? null) : null;
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <section aria-labelledby="account-title" className="max-w-3xl">
      <h1 id="account-title" className="text-3xl font-semibold tracking-tight">
        Account
      </h1>
      <p className="mt-3 flex items-center gap-2 text-[15px] text-secondary">
        Signed in with a test account
        <DemoBadge label="Test" />
      </p>
      <p className="mt-2 text-[15px] leading-relaxed text-secondary">
        Your campus, hub and carts are saved to this account. Restaurants and prices are simulated,
        and nothing is ordered or charged.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            setError(null);
            const result = await signOut();
            setPending(false);
            if (!result.ok) return setError(result.message);
            router.push("/");
          }}
          className="inline-flex h-12 items-center rounded-xl border border-border-strong px-5 text-base font-semibold transition-colors hover:border-foreground active:bg-surface disabled:cursor-wait disabled:opacity-60"
        >
          {pending ? "Signing out…" : "Sign out"}
        </button>
        <Link href="/orders" className="text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
          Your orders
        </Link>
        <Link href="/admin" className="text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
          {role === "admin" ? "Campus dashboard" : "Competition demo dashboard"}
        </Link>
        <Link href="/onboarding" className="text-[15px] font-medium underline underline-offset-4 hover:text-secondary">
          Campus and preferences
        </Link>
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-error">
          {error}
        </p>
      ) : null}
      <DataSummary demo="Not used while signed in" account="Signed in with a test account" swiggy={swiggy} />
      <div className="mt-6 rounded-2xl border border-border p-5">
        <h2 className="text-lg font-semibold tracking-tight">Connect Swiggy</h2>
        <SwiggyChoice swiggy={swiggy} />
      </div>
      <div className="mt-6 rounded-2xl border border-border p-5">
        <h2 className="text-lg font-semibold tracking-tight">Browser demo</h2>
        <p className="mt-1 text-[15px] leading-relaxed text-secondary">
          Opens a separate simulated session in this tab at TISS Main Campus · Main Gate. Nothing from the demo
          is copied into your account.
        </p>
        <TryDemoButton className="mt-3" />
      </div>
      <MoreLinks />
    </section>
  );
}

const MORE_LINKS: { title: string; links: [string, string][] }[] = [
  { title: "Plan ahead", links: [["/zero-wait", "Zero-Wait pickup"], ["/routines", "Routines"]] },
  {
    title: "Campus dining",
    links: [["/campus", "Campus map"], ["/dine-together", "DineTogether"], ["/circles", "Food Circles"], ["/pulse", "Campus Pulse"], ["/settings/social", "Social and privacy settings"]],
  },
  {
    title: "Campus tools",
    links: [["/admin", "Admin"], ["/ambassador", "Ambassador"], ["/staff", "Hub staff"], ["/vendor", "Restaurant partners"]],
  },
  { title: "About", links: [["/credits", "Photo credits"]] },
];

/** Destinations the five-tab mobile bar leaves out. Each page checks its own access. */
function MoreLinks() {
  return (
    <nav aria-label="More from Quad" className="mt-10 grid gap-6 sm:grid-cols-2">
      {MORE_LINKS.map(({ title, links }) => (
        <section key={title} aria-label={title}>
          <h2 className="text-sm font-semibold text-secondary">{title}</h2>
          <ul className="mt-2 flex flex-col">
            {links.map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="flex min-h-11 items-center text-[15px] font-medium hover:text-secondary">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

function DemoOnly({ next, canSignIn }: { next: string; canSignIn: boolean }) {
  const { state } = usePreferences();
  const swiggy = useSwiggy();
  const where = state.status === "ready" ? hubLabelById(state.preferences.hubId) : null;
  if (state.status === "loading") return <div aria-busy="true" aria-label="Loading account" className="h-96" />;
  // Demo-only server and no demo started yet: the entry screen.
  if (state.status !== "ready") return <QuickDemoEntry signInHref={null} />;
  return (
    <section aria-labelledby="demo-title" className="max-w-3xl">
      <h1 id="demo-title" className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
        Demo mode
        <DemoBadge />
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-secondary">
        {where ? `Browsing simulated restaurants at ${where}. ` : "Browsing simulated restaurants. "}
        Your demo cart and orders stay in this browser and are never copied into an account.
      </p>
      <DataSummary
        swiggy={swiggy}
        demo={where ? `In use · ${where}` : "In use on this device"}
        account={canSignIn ? "Not signed in" : "Not available on this server"}
      />
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          href={next}
          className="inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
        >
          Continue in demo
        </Link>
        <ResetDemoButton />
        <ExitDemoButton />
      </div>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
        <Link href="/onboarding" className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 hover:text-secondary">
          Change campus
        </Link>
        <Link href="/campus" className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 hover:text-secondary">
          Change pickup hub
        </Link>
      </p>
      <p className="mt-4 text-[15px] leading-relaxed text-secondary">
        {canSignIn
          ? "To sign in with a Quad test account, exit the demo first. Exiting clears only browser demo data."
          : "Account sign-in isn't set up on this server, so the demo is the way to explore."}
      </p>
      <div className="mt-6 rounded-2xl border border-border p-5">
        <h2 className="text-lg font-semibold tracking-tight">Connect Swiggy</h2>
        <SwiggyChoice swiggy={swiggy} />
      </div>
      <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
        <Link href="/orders" className="font-medium underline underline-offset-4 hover:text-secondary">
          Your demo orders
        </Link>
        <Link href="/admin" className="font-medium underline underline-offset-4 hover:text-secondary">
          Competition demo dashboard
        </Link>
      </p>
      <MoreLinks />
    </section>
  );
}

function SignInForm({ next }: { next: string }) {
  const { signIn } = useSession();
  const router = useRouter();
  const id = useId();
  const emailRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    if (!email || !password) {
      setError("Enter an email address and password.");
      emailRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    const result = await signIn(email, password);
    if (!result.ok) {
      setPending(false);
      setError(result.message);
      return;
    }
    router.push(next);
  };

  const field =
    "mt-1.5 h-12 w-full rounded-xl border border-border-strong bg-background px-4 text-base focus:border-foreground focus:outline-none aria-invalid:border-error";

  return (
    <div className="max-w-md">
      <p className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-secondary">
        Quad test accounts only. Saves your campus, pickup point and carts to the account.
        <DemoBadge label="Test" />
      </p>
        <form onSubmit={(event) => void submit(event)} noValidate className="mt-4 space-y-4">
          <div>
            <label htmlFor={`${id}-email`} className="text-[15px] font-medium">
              Email
            </label>
            <input
              ref={emailRef}
              id={`${id}-email`}
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className={field}
            />
          </div>
          <div>
            <label htmlFor={`${id}-password`} className="text-[15px] font-medium">
              Password
            </label>
            <input
              id={`${id}-password`}
              name="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className={field}
            />
          </div>
          {error ? (
            <p id={`${id}-error`} role="alert" className="text-sm text-error">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={pending}
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-foreground px-6 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75 disabled:cursor-wait disabled:opacity-70"
          >
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
    </div>
  );
}
