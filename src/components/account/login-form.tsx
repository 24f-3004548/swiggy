"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { DemoButton } from "@/components/session/demo-button";
import { demoTab } from "@/lib/client/demo-mode";
import { DemoBadge } from "@/components/demo-badge";
import { sessionMode, useSession } from "@/components/session/session-provider";
import { StatePanel } from "@/components/ui/state-panel";

/** Only same-site paths; anything else returns home. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/";
}

export function LoginView() {
  const { state, retry } = useSession();
  const mode = sessionMode(state);
  const next = safeNext(useSearchParams().get("next"));

  if (mode === "loading") return <div aria-busy="true" aria-label="Loading account" className="h-96" />;
  if (mode === "error") {
    return (
      <StatePanel
        tone="error"
        headingLevel={1}
        title="Couldn't load your session"
        body={state.status === "error" ? state.message : undefined}
        action={{ label: "Try again", onClick: retry }}
      />
    );
  }
  if (mode === "account") return <SignedIn />;
  // "demo" means this server has no account service configured, so a form couldn't work.
  if (mode === "demo") return <DemoOnly next={next} />;
  return <SignInForm next={next} />;
}

function SignedIn() {
  const { signOut, state } = useSession();
  const role = state.status === "ready" ? (state.session.role ?? null) : null;
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <section aria-labelledby="account-title" className="max-w-md">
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
      <DemoButton />
      <MoreLinks />
    </section>
  );
}

const MORE_LINKS: { title: string; links: [string, string][] }[] = [
  { title: "Plan ahead", links: [["/zero-wait", "Zero-Wait pickup"], ["/routines", "Routines"]] },
  {
    title: "Campus dining",
    links: [["/dine-together", "DineTogether"], ["/circles", "Food Circles"], ["/pulse", "Campus Pulse"], ["/settings/social", "Social and privacy settings"]],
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

function DemoOnly({ next }: { next: string }) {
  return (
    <section aria-labelledby="demo-title" className="max-w-md">
      <h1 id="demo-title" className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
        Demo mode
        <DemoBadge />
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-secondary">
        Browse simulated restaurants at Gate 2. Your demo cart stays in this browser
        and is never copied into an account.
      </p>
      <DemoButton exit={demoTab()} />
      <Link
        href={next}
        className="mt-6 inline-flex h-12 items-center rounded-xl bg-foreground px-5 text-base font-semibold text-background transition-colors hover:bg-foreground/85 active:bg-foreground/75"
      >
        Continue in demo mode
      </Link>
      <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
        <Link href="/orders" className="font-medium underline underline-offset-4 hover:text-secondary">
          Your demo orders
        </Link>
        <Link href="/admin" className="font-medium underline underline-offset-4 hover:text-secondary">
          Competition demo dashboard
        </Link>
        <Link href="/onboarding" className="font-medium underline underline-offset-4 hover:text-secondary">
          Campus and preferences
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
      <section aria-labelledby="signin-title">
        <h1 id="signin-title" className="text-3xl font-semibold tracking-tight">
          Sign in
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[15px] text-secondary">
          Test accounts only
          <DemoBadge label="Test" />
        </p>

        <DemoButton />
        <form onSubmit={(event) => void submit(event)} noValidate className="mt-6 space-y-4">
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
      </section>

    </div>
  );
}
